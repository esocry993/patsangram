#!/bin/bash
# Builds the program for the iPhone. Needs a Mac with Xcode, no account of a developer:
# the file is not signed, AltStore signs it with the Apple ID of the user.
#   TDLIB_IOS=<folder from ios-tdlib.sh> scripts/ios.sh       release/Patsangram-<v>.ipa
#   scripts/ios.sh simulator                                  the program for the simulator,
#                                                             with invented chats inside
# UPDATE_REPO=owner/name lets the program look for new versions there.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
version=$(node -p 'require("./package.json").version')
[ ! -e local ] || { echo "The folder local is only for a build of one's own" >&2; exit 1; }
node scripts/privacy.mjs

export IPHONEOS_DEPLOYMENT_TARGET=18.4 PHONE=1
if [ "${1:-}" = simulator ]; then
  # The simulator runs on the processor of the Mac.
  arch=$(uname -m) sdk=iphonesimulator
  target=aarch64-apple-ios-sim
  [ "$arch" = arm64 ] || target=x86_64-apple-ios
  # Telegram is played by a small file that knows a few invented people.
  export TDLIB_IOS=$root/release/stub
  mkdir -p "$TDLIB_IOS"
  xcrun --sdk $sdk clang -arch "$arch" -mios-simulator-version-min=18.4 -O1 -Wall -Werror \
    -c tests/ios/tdlib.c -o "$TDLIB_IOS/stub.o"
  xcrun libtool -static -o "$TDLIB_IOS/libtdjson_all.a" "$TDLIB_IOS/stub.o"
else
  target=aarch64-apple-ios sdk=iphoneos
  [ -f "${TDLIB_IOS:-}/libtdjson_all.a" ] || { echo "First scripts/ios-tdlib.sh" >&2; exit 1; }
fi
rustup target add $target
npm run build
npm test

# No folder of the computer that builds it stays in the program.
swift=$(dirname "$(dirname "$(xcrun -f swiftc)")")/lib/swift/$sdk
export RUSTFLAGS="--remap-path-prefix=$root=/src --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=${RUSTUP_HOME:-$HOME/.rustup}=/rust -L native=$swift -L native=$(xcrun --sdk $sdk --show-sdk-path)/usr/lib/swift"
cargo build --release --locked --features tauri/custom-protocol --target $target \
  --manifest-path src-tauri/Cargo.toml
made=${CARGO_TARGET_DIR:-src-tauri/target}/$target/release

app=$root/release/$sdk/Payload/Patsangram.app
rm -rf "$root/release/$sdk" && mkdir -p "$app"
cp "$made/rustgram" "$app/Patsangram"
xcrun strip -x "$app/Patsangram"
xcrun actool ios/Assets.xcassets --compile "$app" --platform $sdk --app-icon AppIcon \
  --minimum-deployment-target 18.4 --target-device iphone --target-device ipad \
  --output-partial-info-plist "$root/release/$sdk/icons.plist" > /dev/null
sed "s/__VERSION__/$version/g" ios/Info.plist > "$app/Info.plist"
/usr/libexec/PlistBuddy -c "Merge $root/release/$sdk/icons.plist" "$app/Info.plist"
plutil -convert binary1 "$app/Info.plist"
printf 'APPL????' > "$app/PkgInfo"
cp LICENSE "$app/LICENSE.txt"
node scripts/licenses.mjs $target "$app/THIRD-PARTY-LICENSES.txt"
node scripts/privacy.mjs --files "$app"
[ $sdk = iphoneos ] || { echo "$app"; exit 0; }

# It has to start on every iPhone that Info.plist promises.
xcrun vtool -show-build "$app/Patsangram" > "$root/release/build.txt"
cat "$root/release/build.txt"
needs=$(awk '$1 == "minos" || $1 == "version" { print $2; exit }' "$root/release/build.txt")
rm "$root/release/build.txt"
[ -n "$needs" ] && [ "$(printf '%s\n' "$needs" 18.4 | sort -V | tail -1)" = 18.4 ] || {
  echo "The program asks for iOS ${needs:-?}, but 18.4 is promised" >&2
  exit 1
}
ipa=$root/release/Patsangram-$version.ipa
rm -f "$ipa"
(cd "$root/release/$sdk" && zip -q -9 -r -X "$ipa" Payload)
rm -r "$root/release/$sdk"
node scripts/altstore.mjs "$ipa" "$root/release/altstore.json"
