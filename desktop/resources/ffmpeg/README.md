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

| Target | Source | Version | Licence of the binary |
| --- | --- | --- | --- |
| `win32-x64` | [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) release `autobuild-2026-12-09-12-43`, `ffmpeg-n8.1.4-6-gb017be31ff-win64-lgpl-8.1.zip` | FFmpeg 8.1 branch, `n8.1.4-6-gb017be31ff` | LGPL v3 or later |
| `linux-x64` | same release, `ffmpeg-n8.1.4-6-gb017be31ff-linux64-lgpl-8.1.tar.xz` | same | LGPL v3 or later |
| `darwin-arm64` | built from the official source [ffmpeg-8.1.4.tar.xz](https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz) by `scripts/build-ffmpeg-macos.sh` | FFmpeg 8.1.4 | LGPL v2.1 or later |
| `darwin-x64` | same script, cross-compiled (`-arch x86_64`) | FFmpeg 8.1.4 | LGPL v2.1 or later |

SHA-256 (verified by the scripts before use):

- win64 zip `4969ec834ae09d175e339f8fa08c8a22ef789016a949c05dfaee7182d4d286e7`
- linux64 tar.xz `334bdbb655b5ecdd85bfeeda8881c279f8f483d897e9d448f102488974ecd52c`
- FFmpeg 8.1.4 source `8155bdaf6640bfcec206d543a152832d1737a225eb64edf7d9e4f912f0f04bac`

Why macOS is built from source: no prebuilt macOS arm64/x64 FFmpeg from a well-known, versioned,
reproducible publisher is LGPL-only (evermeet.cx, martin-riedl.de, osxexperts and `ffmpeg-static` are GPL
builds; the LGPL ones found are small personal repositories). Building the pinned official tarball
costs about two minutes and needs only Xcode command line tools. A build with a newer Xcode may need
`SDKROOT` pointed at a matching SDK if the command line tools SDK is newer than the linker.

BtbN release tags are retained for a limited time. If the pinned URL 404s, pick a new
`autobuild-*` tag, update the URL/SHA-256 in `scripts/fetch-ffmpeg.mjs`, and update this file.
Each tag's `checksums.sha256` file lists the hashes.

## Build configuration

macOS (ours, `scripts/build-ffmpeg-macos.sh`):

```
--disable-gpl --disable-nonfree --disable-version3 --disable-autodetect --enable-videotoolbox
--enable-zlib --disable-doc --disable-debug --disable-ffplay --disable-network --enable-static
--disable-shared --arch=aarch64|x86_64 --target-os=darwin --cc='clang -arch arm64|x86_64'
--extra-cflags=-mmacosx-version-min=12.0 --extra-ldflags=-mmacosx-version-min=12.0
```

No external libraries are linked besides system frameworks and zlib. x64 builds add
`--enable-cross-compile` (and `--disable-x86asm` when `nasm` is missing).

Windows/Linux (BtbN `lgpl` variant): FFmpeg configured with `--enable-version3` and **without**
`--enable-gpl`, `--enable-nonfree`, `libx264`, `libx265`, `libxvid`, `libvidstab`, `librubberband`.
It does link many third-party libraries (OpenSSL, dav1d, libvpx, libopus, libwebp, ...). The exact
configure line is printed by `ffmpeg -version` and is defined in the BtbN repository at the pinned build.

## What LGPL redistribution requires

1. **Licence text and notice.** Ship `LICENSE.txt` (copied next to the binaries) and tell users the app
   uses FFmpeg under the LGPL. Do not claim FFmpeg as ours.
2. **Corresponding source.** Offer the exact source of the shipped binaries:
   - FFmpeg 8.1.4: <https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz> (macOS builds, unmodified).
   - BtbN builds (Windows/Linux): commit `b017be31ff` of the `release/8.1` branch of
     <https://git.ffmpeg.org/ffmpeg.git> (mirror: <https://github.com/FFmpeg/FFmpeg>), plus the BtbN build
     scripts at <https://github.com/BtbN/FFmpeg-Builds> for the tag above, which pin every dependency.
   Keep these URLs valid for as long as the app version is distributed, or host a copy of the sources.
3. **Replaceability (LGPL).** Users must be able to swap in their own FFmpeg. The binaries are separate
   executables started as child processes, and `PROMPT_STUDIO_FFMPEG_DIR` selects the folder, so
   this holds. Keep them as separate files in the app resources (not embedded in the app binary).
4. **LGPL v3 extras (Windows/Linux builds).** No tivoization or patent-licence restrictions apply to
   a desktop app we distribute; do not add terms that forbid reverse engineering for debugging
   modifications of the library.
5. **macOS signing.** Signing the binaries with our identity (stage 7) is fine; the unsigned source
   remains available.

## For the future "About / licences" page

Show: "This app uses FFmpeg (https://ffmpeg.org) licensed under the LGPL." with the FFmpeg version, the
licence text (`LICENSE.txt` in each platform folder: LGPL v2.1 on macOS, LGPL v3 on Windows/Linux), the
source links above, and a note that you can use your own build via `PROMPT_STUDIO_FFMPEG_DIR`.
The Windows/Linux builds statically include further libraries (OpenSSL, dav1d, libvpx, libopus,
libwebp, FreeType, HarfBuzz, ...) with their own notices; list them with the BtbN build's licence
information or switch those targets to a minimal self-built binary (see risks in the stage 2 hand-off).
