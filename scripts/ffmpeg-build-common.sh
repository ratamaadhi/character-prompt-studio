#!/usr/bin/env bash
# Shared helpers for the ffmpeg build scripts. Source it; do not run it.

_ffmpeg_scripts_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "${_ffmpeg_scripts_dir}/ffmpeg-source.env"

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# fetch_verified <url> <sha256> <dest>
fetch_verified() {
  local url="$1" want="$2" dest="$3" got
  echo "Downloading ${url}"
  curl -fsSL --retry 3 "$url" -o "$dest"
  got="$(sha256_of "$dest")"
  if [ "$got" != "$want" ]; then
    echo "SHA-256 mismatch for ${url}: expected ${want}, got ${got}" >&2
    exit 1
  fi
}

# Only what the app uses (see src/core/media/frames.ts): decode common video from MP4/MOV (also
# WebM/MKV/AVI/TS), run fps/scale/tile (+ the filters ffmpeg inserts for rotation and pixel
# formats), write one JPEG/PNG; ffprobe reads JSON metadata. Everything else is off.
# AV1: ffmpeg's native `av1` decoder is hardware-only; software AV1 needs libdav1d, which we do not
# bundle. Add dav1d here if AV1 references matter.
FF_COMPONENT_ARGS=(
  --disable-everything
  --enable-decoder=h264,hevc,prores,vp8,vp9,mpeg4,mpeg2video,mjpeg,png,rawvideo
  --enable-parser=h264,hevc,vp8,vp9,av1,mpeg4video,mpegvideo,mjpeg,png
  --enable-bsf=vp9_superframe_split,av1_frame_split
  --enable-demuxer=mov,matroska,avi,mpegts,image2
  --enable-muxer=image2,null,mp4,mov
  --enable-encoder=mjpeg,png
  --enable-protocol=file,pipe
  --enable-filter=buffer,buffersink,null,format,fps,scale,tile,select,setpts,crop,pad,trim,transpose,hflip,vflip,rotate,thumbnail
)

# Flags every platform shares: LGPL only (no GPL/version3/nonfree), no autodetected libraries.
FF_COMMON_ARGS=(
  --disable-gpl --disable-nonfree --disable-version3
  --disable-autodetect
  --disable-doc --disable-debug --disable-ffplay --disable-network
  --enable-static --disable-shared
  --enable-zlib
)

# unpack_ffmpeg <workdir>  -> leaves the source tree in <workdir>/ffmpeg-<version>
unpack_ffmpeg() {
  local work="$1"
  fetch_verified "$FFMPEG_URL" "$FFMPEG_SHA256" "$work/ffmpeg.tar.xz"
  tar -xJf "$work/ffmpeg.tar.xz" -C "$work"
}
