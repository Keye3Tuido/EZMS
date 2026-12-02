#!/usr/bin/env bash
set -euo pipefail

source_dir=$(cd "$(dirname "$0")" && pwd)
output=${1:-"$source_dir/../build/ezms.apk"}
sdk=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-"$HOME/Library/Android/sdk"}}
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
signing=${EZMS_SIGNING_DIR:-}
if [[ -z $signing || ! -s $signing/key.pk8 || ! -s $signing/cert.pem ]]; then
  echo '发布构建由 GitHub Actions 提供签名。手动验证时，请将 EZMS_SIGNING_DIR 指向已有的签名文件。' >&2
  exit 1
fi

if [[ -z ${JAVA_HOME:-} && -x '/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/java' ]]; then
  export JAVA_HOME='/Applications/Android Studio.app/Contents/jbr/Contents/Home'
fi
javac=${JAVA_HOME:+"$JAVA_HOME/bin/"}javac

if [[ ! -f $platform || ! -x $tools/apksigner ]]; then
  echo '请安装 Android SDK Platform 35 和 Build-Tools 35.0.0，并设置 ANDROID_HOME。' >&2
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/classes" "$work/dex"
"$tools/aapt2" compile --dir "$source_dir/res" -o "$work/res.zip"
version_args=(--replace-version --version-code "${EZMS_VERSION_CODE:-1}")
if [[ -n ${EZMS_VERSION_NAME:-} ]]; then
  version_args+=(--version-name "$EZMS_VERSION_NAME")
fi
"$tools/aapt2" link -I "$platform" --manifest "$source_dir/AndroidManifest.xml" \
  "${version_args[@]}" -o "$work/unsigned.apk" "$work/res.zip"
"$javac" --release 8 -Xlint:-options -classpath "$platform" -d "$work/classes" \
  "$source_dir"/{ApkDownloadReceiver,ApkUpdate,MainActivity,NoticeViews,SiteCache,SiteUrls,SystemBars}.java
"$tools/d8" --min-api 29 --lib "$platform" --output "$work/dex" "$work"/classes/site/keye3tuido/ezms/*.class
zip -q -j "$work/unsigned.apk" "$work/dex/classes.dex"
"$tools/zipalign" -f 4 "$work/unsigned.apk" "$work/aligned.apk"

"$tools/apksigner" sign --key "$signing/key.pk8" --cert "$signing/cert.pem" \
  --v4-signing-enabled false --out "$work/signed.apk" "$work/aligned.apk"
"$tools/apksigner" verify "$work/signed.apk"
mkdir -p "$(dirname "$output")"
install -m 644 "$work/signed.apk" "$output"
printf 'APK: %s\n' "$output"
