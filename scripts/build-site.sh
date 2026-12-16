#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
output=${1:-"$root/_site"}
version=${EZMS_VERSION_CODE:-1}
if [[ ! $version =~ ^[1-9][0-9]{0,9}$ ]]; then
  echo 'EZMS_VERSION_CODE 必须是正整数字符串。' >&2
  exit 1
fi
tree=${EZMS_ANDROID_TREE:-}
if [[ -n $tree && ! $tree =~ ^[0-9a-f]{40}$ ]]; then
  echo 'EZMS_ANDROID_TREE 必须是 Android 目录的 Git 树哈希。' >&2
  exit 1
fi
mkdir -- "$output"
apk="$output/ezms-$version.apk"
if [[ -n ${EZMS_PREBUILT_APK:-} ]]; then
  cp "$EZMS_PREBUILT_APK" "$apk"
else
  "$root/android/build.sh" "$apk"
fi
# Keep the original download URL for browsers and already installed wrappers.
cp "$apk" "$output/ezms.apk"
cp "$root"/{CNAME,LICENSE,index.html,guide.html,app.js,favicon.svg} "$output/"
for directory in board engine features guide-media shell styles worker; do
  cp -R "$root/$directory" "$output/"
done

python3 "$root/scripts/animation-page.py" "$output"
python3 "$root/scripts/stamp-site-release.py" "$output"
printf '%s\n' "$version" > "$output/ezms-apk-version.txt"
if [[ -n $tree ]]; then
  checksum=$(shasum -a 256 < "$apk")
  printf '%s %s %s\n' "$version" "$tree" "${checksum%% *}" > "$output/ezms-apk-source.txt"
fi
