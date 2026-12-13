# Social media URL import spike

**Result: PASS for video and image posts on Instagram, TikTok (video), Pinterest and Facebook (reel), all with yt-dlp alone and no login.** Videos download normally and pass the app's own `probeVideo` + `extractFrameGrid` unchanged. Image posts make yt-dlp report "No video formats found", but `--ignore-no-formats-error --skip-download --write-thumbnail` saves the full-size image for each item, carousels included. gallery-dl is not needed. X and TikTok photo slideshows are untested.

- Run 2026-12-13 on macOS arm64.
- `yt-dlp 2026.12.12` as the standalone `yt-dlp_macos` binary (36 MB, no Python needed), which is the form the desktop app would bundle. `gallery-dl 1.32.22` via `uvx`, for comparison only.
- One public video post per platform, supplied by the owner. The downloads and grids stay out of the repo (third-party content).

## yt-dlp, no cookies, default format

| Platform | Time | Codec | Size | Duration (stream) | Grid |
|---|---|---|---|---|---|
| Instagram `/p/` (a reel) | 8.0 s | VP9 + AAC | 1080×1920 | 6.77 s | OK |
| TikTok `/video/` | 5.8 s | **HEVC** + AAC | 720×1280 | 15.00 s (container 15.02 s) | OK |
| Pinterest `/pin/` (`id.` subdomain) | 4.9 s | H.264 + AAC | 720×1280 | 10.0 s | OK |

The Instagram metadata had `duration: null`; ffprobe reads it from the file, so it does not matter.

## yt-dlp with `-S "vcodec:h264,res,ext:mp4:m4a" --merge-output-format mp4`

| Platform | Codec | Size |
|---|---|---|
| Instagram | H.264 | 720×1280 |
| TikTok | H.264 | 576×1024 |

Asking for H.264 drops resolution, but the grid tile is at most 682 px (`MAX_GRID_SIDE / 3`), so nothing is lost for analysis. It also avoids HEVC and VP9 in the `<video>` preview: Chromium plays HEVC only where the OS has a hardware decoder, so a default-format TikTok can show a black preview on some Linux and Windows machines.

## gallery-dl on the same URLs

| Platform | Result |
|---|---|
| Instagram | **Failed**: `401 Unauthorized` on the media API without a login |
| TikTok | OK (solves a JS challenge itself) |
| Pinterest | **Failed**: hands video pins to yt-dlp and needs it importable |

For video posts gallery-dl adds nothing over yt-dlp and fails on two of three.

## Round 2: image posts and Facebook

### Plain download

| Post | yt-dlp default |
|---|---|
| Instagram carousel, 10 photos | Each item: `No video formats found!` |
| Instagram single photo | `There is no video in this post` |
| Pinterest image pin | `No video formats found!` |
| Facebook `/reel/` | OK: H.264 + AAC, 720×1280, 10 s, grid OK |

### Images via the metadata thumbnail

yt-dlp still reads the post metadata. For Instagram the best entry in `thumbnails` is the full-size display image, and for Pinterest it is `i.pinimg.com/originals/...`. This command saves one image per item:

```
yt-dlp --ignore-no-formats-error --skip-download --write-thumbnail \
  -o '%(playlist_index|0)02d-%(id)s.%(ext)s' <url>
```

| Post | Time | Files |
|---|---|---|
| Instagram carousel | 10.4 s | 10 JPEGs, 1440×1721 (one 1440×1712), in carousel order via `playlist_index` |
| Instagram single photo | 9.3 s | 1 image, 1440×1920 |
| Pinterest image pin | 4.2 s | 1 JPEG, 1179×2096 (the original) |

**The file extension cannot be trusted.** The Instagram single photo was saved as `.heic`, but `file` and ffprobe both read it as a progressive JPEG. Instagram's CDN URL says one thing and serves another. The import must sniff the type from the bytes (magic number or `sharp().metadata()`), not take it from the name. Today `service.server.ts` trusts the browser's MIME type; a server-side import has no browser, so it needs its own check.

`--dump-json --ignore-no-formats-error` gives the same items as one JSON line each (id, `playlist_index`, `thumbnails`, `thumbnail`) without downloading. A carousel picker can use this to show the items before the user picks one.

### gallery-dl, round 2

| Post | Result |
|---|---|
| Instagram single photo | **Failed**: `401 Unauthorized`, same as round 1 |
| Pinterest image pin | OK, one JPEG |

## Findings

1. **yt-dlp alone covers video and image posts on Instagram, TikTok (video), Pinterest and Facebook (reel), with no cookies.** 4–10 s per post. Images come from the metadata thumbnail, not a video format. gallery-dl adds nothing and fails on Instagram without a login, so the GPL-2 question goes away.
2. **The duration limit is borderline for TikTok.** This post is exactly 15 s and passes only because `probeVideo` prefers the video stream duration (15.00) over the container (15.02). Many TikTok and Instagram videos are longer than 15 s, so D9's "reject, don't trim" rule will reject them. A URL import probably needs a start-time picker, or the D9 rule needs revisiting.
3. **Request H.264.** Use the format sort above.
4. **Carousels need a choice.** A carousel gives up to 10 images, but every slot takes one. The UI must let the user pick which item(s) go to which slot, or import them all into the Gallery (D21) and pick from there.
5. **Sniff image type from the bytes.** See the `.heic` case above.
6. **Still open:**
   - TikTok photo slideshows, Facebook photo posts, and X (video and image). Not tested; no sample URLs.
   - A mixed carousel (photos plus videos). Not tested.
   - Private posts, or posts where Instagram asks for a login (rate limits). Needs `--cookies-from-browser`, which reads the user's browser cookies and must be opt-in.
   - Keeping yt-dlp current. It breaks when platforms change, so the bundled binary needs its own update path, separate from app releases.


## PR 1 core smoke (2026-12-13)

Ran `node --experimental-strip-types src/core/media/url-import.smoke.ts` on macOS arm64, using the verified current yt-dlp release and system Homebrew ffmpeg. Downloads stayed in a temporary directory. The bundled LGPL ffmpeg build was attempted, but its source download was too slow to complete during this run, so bundled ffmpeg remains unverified.

| Post | Result |
|---|---|
| Instagram reel | OK, MP4, 6.77 s |
| TikTok video | OK, MP4, 15 s |
| Pinterest video | OK, MP4, 10 s |
| Facebook reel | OK, MP4, 10 s |
| Instagram carousel | OK, 10 items; first downloaded as JPEG |
| Instagram photo | OK, JPEG |
| Pinterest image | OK, JPEG |

## Round 4: bundled LGPL ffmpeg only (2026-12-13)

ffmpeg 8.1.4 built with `scripts/fetch-ffmpeg.mjs` at `FFMPEG_BUILD_REV=3` (adds the MP4/MOV muxer) for darwin-arm64. The source tarball came from the Gentoo distfiles mirror because ffmpeg.org served about 12 KB/s; its SHA-256 matched the pin in `scripts/ffmpeg-source.env`. The smoke ran with `PATH=/usr/bin:/bin:/usr/sbin:/sbin` (no Homebrew ffmpeg) and `PROMPT_STUDIO_FFMPEG_DIR` pointing at the build. The smoke now also runs `listKeyframes`, `cutClip` from the second keyframe, and `extractFrame`.

**First run: Facebook failed.** With `-f "bv*[vcodec^=avc1]/bv*/b"`, Facebook has no H.264 video-only stream, so yt-dlp took its best video-only stream, which is **AV1**. The bundled ffmpeg has no AV1 decoder: stream-copy cutting worked, but the keyframe list came back empty and frame extraction failed. The filter also missed TikTok's H.264 (named `h264`, not `avc1`) and picked HEVC.

**Fix:** `-f "bv*" -S "vcodec:h264,res,ext:mp4:m4a"`. Sorting picks H.264 even when the metadata lists no codec (Facebook `hd`, Instagram `7` are single H.264 files with audio), and `bv*` takes one file, so nothing is merged.

| Post | Result with the bundled ffmpeg |
|---|---|
| Instagram reel | OK, 6.8 s, keyframes at 0 and 5 s, clip and frame OK |
| TikTok | OK, 15 s, keyframes at 0 and 8.3 s, clip and frame OK |
| Pinterest video | OK, 10 s, 5 keyframes, clip and frame OK |
| Facebook reel | OK, 10 s, keyframes at 0 and 5 s, clip and frame OK |
| Instagram carousel / photo, Pinterest image | OK, JPEG |

yt-dlp never needed a system ffmpeg. **Keyframes are sparse**: the H.264 versions of these posts have a keyframe every 5–8 s, so the start picker offers a start point every 5–8 s, not every second.

## Round 5: frame-accurate cutting with WebCodecs (2026-12-13)

Keyframes 5–8 s apart made stream-copy cutting too coarse, so the owner asked to revisit it. The bundled LGPL ffmpeg has no H.264 encoder, but Chromium does, through WebCodecs. Script: `scripts/webcodecs-check/` (Electron renderer + Mediabunny 1.66.7, MPL-2.0).

`VideoEncoder.isConfigSupported` for `avc1.640028` at 1080×1920 in Electron 45.6.1 (Chromium 156) on darwin-arm64: hardware **yes**, software **yes**. `MediaRecorder` also supports `video/mp4;codecs=avc1`.

Trim 1.3 s → 6.3 s, `video: { codec: "avc", forceTranscode: true, quality: QUALITY_HIGH }`, `audio: { discard: true }`:

| Input | Time | Output |
|---|---|---|
| TikTok H.264 576×1024 | 0.9 s | H.264 576×1024, 5.000 s, no audio |
| TikTok HEVC 720×1280 | 1.0 s | H.264 720×1280, 5.000 s, no audio |
| Instagram VP9 1080×1920 | 1.4 s | H.264 1080×1920, 5.000 s, no audio |

**Frame-accurate.** PSNR of the clip's first frame against the source: 46.7 dB at 1.3 s, versus 22–24 dB at 1.2, 1.4 and 1.5 s.

Decision (owner, 2026-12-13): cut and frame extraction move to the UI with WebCodecs + Mediabunny. `cutClip`, `listKeyframes` and `extractFrame` are removed from `src/core`. The MP4 muxer stays in the ffmpeg build as a safety net for yt-dlp fixups. **Windows and Linux are not tested yet**: run this script in desktop CI on both before the UI PR merges.

The spike script later became the self-contained CI check `scripts/webcodecs-check/` (`pnpm check:webcodecs`): it encodes a synthetic H.264 source, trims it with a forced H.264 transcode, and grabs a JPEG frame, so it needs no downloaded media. It runs in the test workflow on ubuntu, macOS and Windows. On macOS the software encoder is Chromium's OpenH264.

CI result on PR #36 (commit 61d9ecc), Electron 45.6.1, GitHub runners: `pnpm check:webcodecs` passes on **win32-x64, linux-x64 and darwin-arm64**. All three report H.264 encoding with `prefer-software` only (the runners have no hardware encoder), a 5.000 s H.264 clip without audio, and a JPEG frame. The software path is enough on every desktop platform.
