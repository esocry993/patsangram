#!/bin/bash
# Builds what is published for Windows: the installer and the archive for updates.
# Works on Linux, GitHub Actions runs exactly this file (.github/workflows/release.yml).
#   scripts/release.sh            the result is in the folder release
# UPDATE_REPO=owner/name lets the program look for new versions there.
# STATS_HOST=counter.example.com gives it the anonymous count of installations, see server.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD target=x86_64-pc-windows-gnu
version=$(node -p 'require("./package.json").version')
# What people see, see scripts/version.mjs.
called=$(node scripts/version.mjs "$version")
# What is given to others must let them in: nobody is asked for an API ID of their own.
if [ -n "${UPDATE_REPO:-}" ] && { [ -z "${TELEGRAM_API_ID:-}" ] || [ -z "${TELEGRAM_API_HASH:-}" ]; }; then
  echo "::error::Нет секретов TELEGRAM_API_ID и TELEGRAM_API_HASH: Settings, Secrets and variables, Actions" >&2
  exit 1
fi
[ ! -e local ] || { echo "The folder local is only for a build of one's own" >&2; exit 1; }
# Nobody may be told that nothing is counted when something is.
if [ -n "${STATS_HOST:-}" ] && ! grep -q 'server/worker.js' docs/PRIVACY.md; then
  echo "::error::STATS_HOST is set, but docs/PRIVACY.md does not tell about the count of installations" >&2
  exit 1
fi
node scripts/privacy.mjs

dll=node_modules/@prebuilt-tdlib/win32-x64/tdjson.dll
if [ ! -f "$dll" ]; then
  tdlib=$(node -p 'require("./package-lock.json").packages["node_modules/@prebuilt-tdlib/win32-x64"].version')
  npm install --no-save --force --ignore-scripts "@prebuilt-tdlib/win32-x64@$tdlib"
fi
npm run build
node scripts/privacy.mjs --files dist
npm test

# No folder of the computer that builds it stays in the program.
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc
export RUSTFLAGS="--remap-path-prefix=$root=/src --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=${RUSTUP_HOME:-$HOME/.rustup}=/rust"
cargo build --release --locked --features tauri/custom-protocol --target $target \
  --manifest-path src-tauri/Cargo.toml ${CARGO_EXTRA:-}
made=${CARGO_TARGET_DIR:-src-tauri/target}/$target/release

rm -rf release && mkdir -p release/stage
stage=$root/release/stage
cp "$made/potsangram.exe" "$stage/Potsangram.exe"
cp "$dll" "$stage/tdjson.dll"
# The same name lies there for three kinds of processors. With the wrong one the program does
# not start at all (0xc000007b), as it was in 0.9.0.
loader=$(find "$made" -path '*/x64/WebView2Loader.dll' | head -1)
cp "$loader" "$stage/"
for file in "$stage"/*.exe "$stage"/*.dll; do
  x86_64-w64-mingw32-objdump -f "$file" | grep -q 'file format pei-x86-64' ||
    { echo "::error::Не для x64: $(basename "$file")" >&2; exit 1; }
done
cp LICENSE "$stage/LICENSE.txt"
node scripts/licenses.mjs $target "$stage/THIRD-PARTY-LICENSES.txt"
node scripts/privacy.mjs --files "$stage"

# The program looks for its update by this name, see releases.rs.
(cd "$stage" && zip -q -9 -X "../Potsangram-$version-windows-x64.zip" *)
art=$(mktemp -d)
node scripts/installer-bmp.mjs "$art"
makensis -V2 -INPUTCHARSET UTF8 -DVERSION="$version" -DCALLED="$called" -DROOT="$root" -DSTAGE="$stage" -DART="$art" \
  -DOUT="$root/release/Potsangram-Setup-$called-x64.exe" scripts/installer.nsi
# Copies from before 0.8.0 know only these two names and would never see a new version without
# them. It is the same program, after that they find the archive above.
mv "$stage/Potsangram.exe" "$stage/Rustgram.exe"
(cd "$stage" && zip -q -9 -X "../Patsangram-$version-windows-x64.zip" *)
rm -r "$stage"
node scripts/privacy.mjs --files release
(cd release && sha256sum * | tee SHA256SUMS.txt)
