#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
output=${1:-"$root/_site"}
mkdir -- "$output"
"$root/android/build.sh" "$output/ezms.apk"
cp "$root"/{CNAME,LICENSE,index.html,guide.html,app.js,favicon.svg} "$output/"
for directory in board engine features guide-media shell styles worker; do
  cp -R "$root/$directory" "$output/"
done

python3 "$root/scripts/stamp-site-release.py" "$output"
