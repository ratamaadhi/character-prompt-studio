#!/usr/bin/env bash
# Builds LGPL-2.1+ ffmpeg + ffprobe for macOS from the official FFmpeg source tarball.
# Usage: scripts/build-ffmpeg-macos.sh <arm64|x64> <output-dir>
# Needs Xcode command line tools and make. nasm is optional (x64 builds are slower without it).
# Called by scripts/fetch-ffmpeg.mjs; can also be run by hand.
set -euo pipefail

FFMPEG_VERSION="8.1.4"
FFMPEG_URL="https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz"
FFMPEG_SHA256="8155bdaf6640bfcec206d543a152832d1737a225eb64edf7d9e4f912f0f04bac"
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

work="$(mktemp -d "${TMPDIR:-/tmp}/ffmpeg-build.XXXXXX")"
trap 'rm -rf "$work"' EXIT

echo "Downloading FFmpeg ${FFMPEG_VERSION} source..."
curl -fsSL "$FFMPEG_URL" -o "$work/ffmpeg.tar.xz"
actual="$(shasum -a 256 "$work/ffmpeg.tar.xz" | cut -d' ' -f1)"
if [ "$actual" != "$FFMPEG_SHA256" ]; then
  echo "SHA-256 mismatch for FFmpeg source: expected $FFMPEG_SHA256, got $actual" >&2
  exit 1
fi
tar -xJf "$work/ffmpeg.tar.xz" -C "$work"
cd "$work/ffmpeg-${FFMPEG_VERSION}"

args=(
  --disable-gpl --disable-nonfree --disable-version3
  --disable-autodetect
  --enable-videotoolbox --enable-zlib
  --disable-doc --disable-debug --disable-ffplay --disable-network
  --enable-static --disable-shared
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
