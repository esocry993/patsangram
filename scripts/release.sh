#!/bin/bash
# Builds what is published for Windows: the installer and the archive for updates.
# Works on Linux, GitHub Actions runs exactly this file (.github/workflows/release.yml).
#   scripts/release.sh            the result is in the folder release
# UPDATE_REPO=owner/name lets the program look for new versions there.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD target=x86_64-pc-windows-gnu
version=$(node -p 'require("./package.json").version')
[ ! -e local ] || { echo "The folder local is only for a build of one's own" >&2; exit 1; }
node scripts/privacy.mjs

dll=node_modules/@prebuilt-tdlib/win32-x64/tdjson.dll
if [ ! -f "$dll" ]; then
  tdlib=$(node -p 'require("./package-lock.json").packages["node_modules/@prebuilt-tdlib/win32-x64"].version')
  npm install --no-save --force --ignore-scripts "@prebuilt-tdlib/win32-x64@$tdlib"
fi
npm run build
npm test

# No folder of the computer that builds it stays in the program.
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc
export RUSTFLAGS="--remap-path-prefix=$root=/src --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=${RUSTUP_HOME:-$HOME/.rustup}=/rust"
cargo build --release --locked --features tauri/custom-protocol --target $target \
  --manifest-path src-tauri/Cargo.toml ${CARGO_EXTRA:-}
made=${CARGO_TARGET_DIR:-src-tauri/target}/$target/release

rm -rf release && mkdir -p release/stage
stage=$root/release/stage
cp "$made/rustgram.exe" "$stage/Rustgram.exe"
cp "$dll" "$stage/tdjson.dll"
loader=$(find "$made" -name WebView2Loader.dll | head -1)
cp "$loader" "$stage/"
cp LICENSE "$stage/LICENSE.txt"
node scripts/licenses.mjs $target "$stage/THIRD-PARTY-LICENSES.txt"
node scripts/privacy.mjs --files "$stage"

(cd "$stage" && zip -q -9 -X "../Patsangram-$version-windows-x64.zip" *)
makensis -V2 -INPUTCHARSET UTF8 -DVERSION="$version" -DROOT="$root" -DSTAGE="$stage" \
  -DOUT="$root/release/Patsangram-Setup-$version-x64.exe" scripts/installer.nsi
rm -r "$stage"
node scripts/privacy.mjs --files release
(cd release && sha256sum * | tee SHA256SUMS.txt)
