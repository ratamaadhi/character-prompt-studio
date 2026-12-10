# Bundled ffmpeg / ffprobe

The desktop app ships its own `ffmpeg` and `ffprobe` so video works on machines without ffmpeg (D9, D17).
The binaries are **not committed**. Fetch them with:

```bash
pnpm ffmpeg:fetch                                   # current platform/arch
node scripts/fetch-ffmpeg.mjs --platform win32 --arch x64
```

Output: `desktop/resources/ffmpeg/<platform>-<arch>/{ffmpeg,ffprobe}` (`.exe` on Windows) plus the upstream
`LICENSE.txt` and a `.release` marker (the script is idempotent; `--force` refetches). At runtime the app
sets `PROMPT_STUDIO_FFMPEG_DIR` to that folder; web mode (`pnpm dev`) uses ffmpeg from `PATH`.

## Sources (pinned)

All four targets are built from the same pinned inputs, listed in `scripts/ffmpeg-source.env`
(version, URL, SHA-256, and `FFMPEG_BUILD_REV`, which is bumped when the configure line changes):

| Target | Built by | Where | Licence of the binary |
| --- | --- | --- | --- |
| `darwin-arm64`, `darwin-x64` | `scripts/build-ffmpeg-macos.sh` | macOS (Xcode command line tools); x64 on an Intel runner | LGPL v2.1 or later |
| `linux-x64` | `scripts/build-ffmpeg-portable.sh linux-x64` | Linux x64, native (CI: `ubuntu-22.04`, glibc 2.35 baseline) | LGPL v2.1 or later |
| `win32-x64` | `scripts/build-ffmpeg-portable.sh win32-x64` | cross-compiled with mingw-w64 on Linux | LGPL v2.1 or later |

- FFmpeg 8.1.4 source: <https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz>, SHA-256
  `8155bdaf6640bfcec206d543a152832d1737a225eb64edf7d9e4f912f0f04bac`
- zlib 1.3.1 (Linux and Windows only, linked statically; macOS uses the SDK's zlib), SHA-256
  `9a93b2b7dfdac77ceba5a558a580e74667dd6fede4585b91eefb60f03b72df23`

The scripts verify both checksums before building. The `.release` marker is
`ffmpeg-<version>-source-lgpl-minimal-r<build rev>`; a folder with a matching marker is reused as is
(that is how CI restores a cached or cross-compiled build).

Why we build instead of downloading: no prebuilt FFmpeg from a well-known, versioned publisher is both
LGPL-only and minimal. The BtbN `lgpl` builds we used first are LGPL v3 (`--enable-version3`), statically
link a dozen libraries (OpenSSL, dav1d, libvpx, libopus, libwebp, FreeType, HarfBuzz, ...) and weigh about
134 MB per binary. The self-built binaries contain only what the app calls and are a few MB each.

Why Windows is cross-compiled on Linux instead of built on the Windows runner with MSYS2: FFmpeg's
`configure` and `make` are several times slower under MSYS2, the pacman toolchain moves under us, and the
mingw-w64 cross toolchain from apt on a pinned `ubuntu-22.04` image is fast and reproducible (it is also
how BtbN builds). The Windows installer job downloads the artifact from the cross-compile job; the
`.release` marker travels with it, so `pnpm ffmpeg:fetch` there is a no-op check. A Windows host cannot
build `win32-x64` itself (the script says so); build it on Linux or macOS (`brew install mingw-w64 nasm`).

Local requirements: macOS needs Xcode command line tools (a newer SDK than the linker may need
`SDKROOT`; the script defaults it to `xcrun --sdk macosx --show-sdk-path` and honours a value you set).
Linux and Windows builds need `build-essential nasm make curl xz-utils` (+ `gcc-mingw-w64-x86-64` for Windows).

## Build configuration

Shared by every target (`scripts/ffmpeg-build-common.sh`):

```
--disable-gpl --disable-nonfree --disable-version3 --disable-autodetect --disable-doc --disable-debug
--disable-ffplay --disable-network --enable-static --disable-shared --enable-zlib
--disable-everything
--enable-decoder=h264,hevc,prores,vp8,vp9,mpeg4,mpeg2video,mjpeg,png,rawvideo
--enable-parser=h264,hevc,vp8,vp9,av1,mpeg4video,mpegvideo,mjpeg,png
--enable-bsf=vp9_superframe_split,av1_frame_split
--enable-demuxer=mov,matroska,avi,mpegts,image2
--enable-muxer=image2,null --enable-encoder=mjpeg,png --enable-protocol=file,pipe
--enable-filter=buffer,buffersink,null,format,fps,scale,tile,select,setpts,crop,pad,trim,transpose,hflip,vflip,rotate,thumbnail
```

Per platform, appended to the above:

- `darwin-*`: `--enable-videotoolbox --enable-hwaccel=h264_videotoolbox,hevc_videotoolbox,prores_videotoolbox,vp9_videotoolbox --arch=aarch64|x86_64 --target-os=darwin --cc='clang -arch arm64|x86_64' --extra-cflags=-mmacosx-version-min=12.0 --extra-ldflags=-mmacosx-version-min=12.0` (x64 on an arm64 host adds `--enable-cross-compile`; `--disable-x86asm` when `nasm` is missing).
- `linux-x64`: `--arch=x86_64 --target-os=linux --extra-ldflags=-Wl,--gc-sections` plus `-I/-L` of the static zlib. Dynamically links only glibc (`libc`, `libm`, `libpthread`/`libdl` stubs).
- `win32-x64`: `--arch=x86_64 --target-os=mingw32 --cross-prefix=x86_64-w64-mingw32- --enable-cross-compile --extra-ldflags=-static` plus `-I/-L` of the static zlib. Fully static: no DLLs besides Windows system libraries.

What this covers: H.264, HEVC, ProRes, VP8/VP9, MPEG-4 and MPEG-2 video, Motion JPEG; MP4/MOV, WebM/MKV,
AVI, MPEG-TS containers; `fps`/`scale`/`tile` plus the rotation and pixel-format filters ffmpeg inserts on
its own; JPEG and PNG output; `ffprobe` JSON. Audio is not decoded (the app only writes images).
**Known gap: AV1.** FFmpeg's native `av1` decoder is hardware-only; software AV1 needs libdav1d (BSD-2),
which is not bundled (this was already true of the previous macOS build). Add dav1d to the build if AV1
references matter. Anything else the app starts to need must be added to the component list and
`FFMPEG_BUILD_REV` bumped, otherwise ffmpeg reports "no decoder found".

## What LGPL redistribution requires

1. **Licence text and notice.** Ship `LICENSE.txt` (copied next to the binaries) and tell users the app
   uses FFmpeg under the LGPL. Do not claim FFmpeg as ours.
2. **Corresponding source.** Offer the exact source of the shipped binaries:
   - FFmpeg 8.1.4, unmodified: <https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz>
   - zlib 1.3.1 (Linux/Windows builds): <https://zlib.net/fossils/zlib-1.3.1.tar.gz>
   - The build scripts and exact configure line: `scripts/` in this repository at the release tag
     (`ffmpeg-source.env`, `ffmpeg-build-common.sh`, `build-ffmpeg-*.sh`).
   Keep these URLs valid for as long as the app version is distributed, or host a copy of the sources.
3. **Replaceability (LGPL).** Users must be able to swap in their own FFmpeg. The binaries are separate
   executables started as child processes, and `PROMPT_STUDIO_FFMPEG_DIR` selects the folder, so
   this holds. Keep them as separate files in the app resources (not embedded in the app binary).
4. **Version.** All builds are LGPL v2.1 or later (no `--enable-version3`, `--enable-gpl`, `--enable-nonfree`).
   Never add libraries that would raise that (x264, x265, fdk-aac, ...) without a new decision.
5. **macOS signing.** Signing the binaries with our identity (stage 7) is fine; the unsigned source
   remains available.

## For the future "About / licences" page

Show: "This app uses FFmpeg (https://ffmpeg.org) licensed under the LGPL." with the FFmpeg version, the
licence text (`LICENSE.txt` in each platform folder: LGPL v2.1, plus the zlib licence on Windows/Linux), the
source links above, and a note that you can use your own build via `PROMPT_STUDIO_FFMPEG_DIR`.
