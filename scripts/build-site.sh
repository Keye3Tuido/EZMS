#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
output=${1:-"$root/_site"}
version=${EZMS_VERSION_CODE:-1}
if [[ ! $version =~ ^[1-9][0-9]{0,9}$ ]]; then
  echo 'EZMS_VERSION_CODE 必须是正整数字符串。' >&2
  exit 1
fi
mkdir -- "$output"
"$root/android/build.sh" "$output/ezms-$version.apk"
# Keep the original download URL for browsers and already installed wrappers.
cp "$output/ezms-$version.apk" "$output/ezms.apk"
cp "$root"/{CNAME,LICENSE,index.html,guide.html,app.js,favicon.svg} "$output/"
for directory in board engine features guide-media shell styles worker; do
  cp -R "$root/$directory" "$output/"
done

python3 "$root/scripts/stamp-site-release.py" "$output"
printf '%s\n' "$version" > "$output/ezms-apk-version.txt"
