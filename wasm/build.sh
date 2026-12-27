#!/bin/sh
# Rebuilds lab/web/vision-wasm.js. Needs clang and lld; no Emscripten.
set -e
cd "$(dirname "$0")/.."
GCC=$(g++ -dumpversion | cut -d. -f1)
ARCH=$(g++ -dumpmachine)
OUT=$(mktemp)
clang++ --target=wasm32 -std=c++17 -O3 -fno-exceptions -fno-rtti -fno-builtin-memcpy -fno-builtin-memmove -fno-builtin-memset \
  -nostdlib -nostdinc++ -DEDGECAM_WASM -Iwasm/include -Isrc \
  -isystem /usr/include/c++/$GCC -isystem /usr/include/$ARCH/c++/$GCC -isystem /usr/include/c++/$GCC/backward \
  -idirafter /usr/include/$ARCH -idirafter /usr/include \
  -Wl,--no-entry,--gc-sections,-z,stack-size=262144 \
  wasm/vision_wasm.cpp src/frame.cpp src/motion.cpp src/tracker.cpp -o "$OUT"
printf 'export default "%s";\n' "$(base64 -w0 "$OUT")" > lab/web/vision-wasm.js
wc -c < "$OUT"
rm -f "$OUT"
