#!/bin/bash
# TDLib for the iPhone, built from its own sources: the same version as on Windows. Needs a
# Mac with Xcode, cmake and gperf. Takes about half an hour, GitHub Actions keeps the result.
#   scripts/ios-tdlib.sh <folder>      leaves libtdjson_all.a there
set -euo pipefail
[ $# = 1 ] || { echo "Where to?" >&2; exit 1; }
mkdir -p "$1"
out=$(cd "$1" && pwd) work=$(mktemp -d)
ios=18.4 cores=$(sysctl -n hw.ncpu)
# TDLib 1.8.72 and OpenSSL 3.5.9. A commit cannot be replaced the way a tag can.
tdlib=ba53e6aefe05047ca11c476bfad519c5d580e7d5
openssl=45e844fa2a14ec92d146bd8f5778ac130b6625fb

take() {
  git init -q "$work/$3"
  # The network of a fresh machine is not always there at once.
  for pause in 5 20 60 0; do
    git -C "$work/$3" fetch -q --depth 1 "$1" "$2" && break
    [ $pause != 0 ] || return 1
    sleep $pause
  done
  git -C "$work/$3" checkout -q FETCH_HEAD
  [ "$(git -C "$work/$3" rev-parse HEAD)" = "$2" ]
}
take https://github.com/openssl/openssl $openssl openssl
take https://github.com/tdlib/td $tdlib td

echo "OpenSSL"
cd "$work/openssl"
./Configure ios64-xcrun no-shared no-dso no-engine no-apps no-tests no-docs no-legacy \
  "-mios-version-min=$ios" --prefix="$work/ssl" --libdir=lib > "$work/openssl.log"
make -j"$cores" build_libs >> "$work/openssl.log" 2>&1 || { tail -50 "$work/openssl.log"; exit 1; }
make install_dev >> "$work/openssl.log" 2>&1

echo "TDLib: sources that it generates for itself"
cmake -S "$work/td" -B "$work/native" -DTD_GENERATE_SOURCE_FILES=ON > "$work/td.log"
cmake --build "$work/native" -j"$cores" >> "$work/td.log" 2>&1 || { tail -50 "$work/td.log"; exit 1; }

echo "TDLib"
cmake -S "$work/td" -B "$work/ios" -DCMAKE_BUILD_TYPE=MinSizeRel \
  -DCMAKE_TOOLCHAIN_FILE="$work/td/CMake/iOS.cmake" -DIOS_PLATFORM=OS -DIOS_ARCH=arm64 \
  -DIOS_DEPLOYMENT_TARGET=$ios \
  -DOPENSSL_FOUND=1 -DOPENSSL_INCLUDE_DIR="$work/ssl/include" \
  -DOPENSSL_CRYPTO_LIBRARY="$work/ssl/lib/libcrypto.a" \
  -DOPENSSL_SSL_LIBRARY="$work/ssl/lib/libssl.a" \
  "-DOPENSSL_LIBRARIES=$work/ssl/lib/libssl.a;$work/ssl/lib/libcrypto.a" >> "$work/td.log"
cmake --build "$work/ios" --target tdjson_static -j"$cores" >> "$work/td.log" 2>&1 ||
  { grep -A8 "error:" "$work/td.log" || tail -80 "$work/td.log"; exit 1; }

# Everything in one file, only the four functions of the JSON interface are asked for.
find "$work/ios" -name '*.a' -print0 | xargs -0 xcrun libtool -static -no_warning_for_no_symbols \
  -o "$out/libtdjson_all.a" "$work/ssl/lib/libssl.a" "$work/ssl/lib/libcrypto.a"
# Not through a pipe: grep stops at the first match, and nm would then count as failed.
nm -gU "$out/libtdjson_all.a" > "$work/names" 2>/dev/null || true
grep -q ' T _td_create_client_id$' "$work/names" || { echo "No td_create_client_id inside" >&2; exit 1; }
ls -l "$out"
rm -rf "$work"
