#!/usr/bin/env bash
# Builds LGPL-2.1+ ffmpeg + ffprobe for Linux x64 (native) or Windows x64 (mingw-w64 cross-compile on Linux).
# Usage: scripts/build-ffmpeg-portable.sh <linux-x64|win32-x64> <output-dir>
# Needs (Debian/Ubuntu): build-essential nasm make curl xz-utils; for win32-x64 also gcc-mingw-w64-x86-64.
# Build Linux on the oldest glibc you want to support (CI uses ubuntu-22.04).
# Called by scripts/fetch-ffmpeg.mjs; can also be run by hand.
set -euo pipefail
# shellcheck disable=SC1091
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/ffmpeg-build-common.sh"

target="${1:?usage: build-ffmpeg-portable.sh <linux-x64|win32-x64> <output-dir>}"
out="${2:?usage: build-ffmpeg-portable.sh <linux-x64|win32-x64> <output-dir>}"

# FFMPEG_TEST_ARCH lets CI/dev containers smoke-test the Linux recipe on another CPU (e.g. aarch64).
ff_arch="${FFMPEG_TEST_ARCH:-x86_64}"
case "$target" in
  linux-x64)
    exe=""; strip_cmd="strip"
    target_args=(--arch="$ff_arch" --target-os=linux --extra-ldflags="-Wl,--gc-sections")
    zlib_build() { ./configure --static --prefix="$1" && make -j"$jobs" install; }
    ;;
  win32-x64)
    command -v x86_64-w64-mingw32-gcc >/dev/null 2>&1 || { echo "x86_64-w64-mingw32-gcc not found (apt install gcc-mingw-w64-x86-64)" >&2; exit 1; }
    exe=".exe"; strip_cmd="x86_64-w64-mingw32-strip"
    # -static: no libgcc/libwinpthread DLLs next to the executables.
    target_args=(--arch=x86_64 --target-os=mingw32 --cross-prefix=x86_64-w64-mingw32- --enable-cross-compile --extra-ldflags="-static")
    zlib_build() {
      make -f win32/Makefile.gcc PREFIX=x86_64-w64-mingw32- -j"$jobs" libz.a
      mkdir -p "$1/include" "$1/lib"
      cp zlib.h zconf.h "$1/include/"
      cp libz.a "$1/lib/"
    }
    ;;
  *) echo "Unknown target: $target (use linux-x64 or win32-x64)" >&2; exit 1 ;;
esac

jobs="$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 2)"
work="$(mktemp -d "${TMPDIR:-/tmp}/ffmpeg-build.XXXXXX")"
trap 'rm -rf "$work"' EXIT
prefix="$work/prefix"

fetch_verified "$ZLIB_URL" "$ZLIB_SHA256" "$work/zlib.tar.gz"
tar -xzf "$work/zlib.tar.gz" -C "$work"
( cd "$work/zlib-${ZLIB_VERSION}" && zlib_build "$prefix" )

unpack_ffmpeg "$work"
cd "$work/ffmpeg-${FFMPEG_VERSION}"

args=(
  "${FF_COMMON_ARGS[@]}"
  "${FF_COMPONENT_ARGS[@]}"
  "${target_args[@]}"
  --extra-cflags="-I$prefix/include"
  --extra-ldflags="-L$prefix/lib"
)
[ "$ff_arch" = "x86_64" ] && ! command -v nasm >/dev/null 2>&1 && { echo "nasm is required (apt install nasm)" >&2; exit 1; }

./configure "${args[@]}"
make -j"$jobs" "ffmpeg${exe}" "ffprobe${exe}"

mkdir -p "$out"
cp "ffmpeg${exe}" "ffprobe${exe}" "$out/"
{
  cat COPYING.LGPLv2.1
  printf '\n\n----------------------------------------------------------------------\n'
  printf 'Statically linked component: zlib %s (zlib licence)\n\n' "$ZLIB_VERSION"
  cat "$work/zlib-${ZLIB_VERSION}/LICENSE"
} > "$out/LICENSE.txt"
"$strip_cmd" "$out/ffmpeg${exe}" "$out/ffprobe${exe}"
chmod 755 "$out/ffmpeg${exe}" "$out/ffprobe${exe}"
echo "Built ffmpeg ${FFMPEG_VERSION} (${target}) -> $out"
