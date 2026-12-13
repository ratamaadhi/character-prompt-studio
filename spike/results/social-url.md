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
