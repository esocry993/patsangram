#!/bin/bash
# Starts the program in the simulator of the iPhone with invented chats, walks through it and
# takes pictures. Needs a Mac:  scripts/ios.sh simulator && scripts/ios-simulator.sh [folder]
set -euo pipefail
cd "$(dirname "$0")/.."
app=$PWD/release/iphonesimulator/Payload/Patsangram.app
out=${1:-release/pictures}
id=dev.patsangram.app
work=$(mktemp -d)
mkdir -p "$out"

# The newest small iPhone of this Xcode.
phone=$(xcrun simctl list devices available --json | node -e '
  const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"))
  const list = Object.entries(devices)
    .filter(([system]) => system.includes(".iOS-"))
    .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
    .flatMap(([, all]) => all.filter((d) => /^iPhone \d+( Pro)?$/.test(d.name)))
  console.log(list.at(-1).udid)')
xcrun simctl bootstatus "$phone" -b
xcrun simctl status_bar "$phone" override --time 9:41 --batteryState charged --batteryLevel 100 \
  --wifiBars 3 --cellularBars 4 || true
xcrun simctl install "$phone" "$app"
files="$(xcrun simctl get_app_container "$phone" $id data)/Library/Application Support/dev.rustgram.desktop/files"
mkdir -p "$files/photos" "$files/profile_photos"
cp tests/ui/media/ava?.png "$files/profile_photos/"
cp tests/ui/media/photo1.jpg "$files/photos/"
node tests/ios/scene.mjs "$work/scene.txt"

export SIMCTL_CHILD_SCENE=$work/scene.txt SIMCTL_CHILD_SCENE_LOG=$work/log.txt
export SIMCTL_CHILD_SCENE_FILES=$files SIMCTL_CHILD_WALK=$PWD/tests/ios/walk.js
xcrun simctl launch --stdout="$work/out.txt" --stderr="$work/err.txt" "$phone" $id

words() { grep -o '"query":"walk [^"]*"' "$work/log.txt" 2>/dev/null | cut -d'"' -f4 | cut -c6- || true; }
taken=""
for _ in $(seq 400); do
  sleep 0.5
  while read -r word; do
    case "$word|$taken" in
      "|"* | failed* | done* | *"|"*" $word "*) ;;
      *)
        sleep 1
        xcrun simctl io "$phone" screenshot "$out/iphone-$word.png"
        taken="$taken $word "
        ;;
    esac
  done < <(words)
  words | grep '^done$\|^failed' > /dev/null && break
done
xcrun simctl io "$phone" screenshot "$out/last.png"
xcrun simctl shutdown "$phone" || true
echo "Said:"
words
if ! words | grep '^done$' > /dev/null; then
  tail -40 "$work/out.txt" "$work/err.txt" || true
  cut -c1-200 "$work/log.txt" | tail -40 || true
  exit 1
fi
rm "$out/last.png"
