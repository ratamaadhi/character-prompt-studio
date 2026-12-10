#!/usr/bin/env bash
# Builds LGPL-2.1+ ffmpeg + ffprobe for macOS from the official FFmpeg source tarball.
# Usage: scripts/build-ffmpeg-macos.sh <arm64|x64> <output-dir>
# Needs Xcode command line tools and make. nasm is optional (x64 builds are slower without it).
# Called by scripts/fetch-ffmpeg.mjs; can also be run by hand.
set -euo pipefail
# shellcheck disable=SC1091
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/ffmpeg-build-common.sh"

MIN_MACOS="12.0"

arch="${1:?usage: build-ffmpeg-macos.sh <arm64|x64> <output-dir>}"
out="${2:?usage: build-ffmpeg-macos.sh <arm64|x64> <output-dir>}"

case "$arch" in
  arm64) cc_arch="arm64"; ff_arch="aarch64" ;;
  x64)   cc_arch="x86_64"; ff_arch="x86_64" ;;
  *) echo "Unknown arch: $arch (use arm64 or x64)" >&2; exit 1 ;;
esac

# Native arch of the build machine in the same arm64/x64 vocabulary.
host_arch="$(uname -m)"
[ "$host_arch" = "x86_64" ] && host_arch="x64" || host_arch="arm64"

# A newer Xcode SDK than the linker in the active toolchain breaks linking; when SDKROOT is not set,
# prefer the SDK that `xcrun` reports for the active developer dir (this is what Xcode itself uses).
if [ -z "${SDKROOT:-}" ] && command -v xcrun >/dev/null 2>&1; then
  SDKROOT="$(xcrun --sdk macosx --show-sdk-path 2>/dev/null || true)"
  export SDKROOT
fi
[ -n "${SDKROOT:-}" ] && echo "Using SDKROOT=${SDKROOT}"

work="$(mktemp -d "${TMPDIR:-/tmp}/ffmpeg-build.XXXXXX")"
trap 'rm -rf "$work"' EXIT

unpack_ffmpeg "$work"
cd "$work/ffmpeg-${FFMPEG_VERSION}"

args=(
  "${FF_COMMON_ARGS[@]}"
  "${FF_COMPONENT_ARGS[@]}"
  --enable-videotoolbox
  --enable-hwaccel=h264_videotoolbox,hevc_videotoolbox,prores_videotoolbox,vp9_videotoolbox
  --arch="$ff_arch" --target-os=darwin
  --cc="clang -arch $cc_arch"
  --extra-cflags="-mmacosx-version-min=$MIN_MACOS"
  --extra-ldflags="-mmacosx-version-min=$MIN_MACOS"
)
if [ "$host_arch" != "$arch" ]; then
  args+=(--enable-cross-compile)
fi
if [ "$arch" = "x64" ] && ! command -v nasm >/dev/null 2>&1; then
  args+=(--disable-x86asm)
fi

./configure "${args[@]}"
make -j"$(sysctl -n hw.ncpu)" ffmpeg ffprobe

mkdir -p "$out"
cp ffmpeg ffprobe "$out/"
cp COPYING.LGPLv2.1 "$out/LICENSE.txt"
strip "$out/ffmpeg" "$out/ffprobe"
chmod 755 "$out/ffmpeg" "$out/ffprobe"
echo "Built ffmpeg ${FFMPEG_VERSION} (${arch}) -> $out"
