#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
run=${GITHUB_RUN_NUMBER:?GitHub Actions run number is required}
version=$(python3 - <<'PYTHON'
import xml.etree.ElementTree as ET

manifest = ET.parse('android/AndroidManifest.xml').getroot()
print(manifest.attrib['{http://schemas.android.com/apk/res/android}versionName'])
PYTHON
)
if [[ ! $version =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.0$ || ! $run =~ ^[1-9][0-9]{0,9}$ ]]; then
  echo '请将 APK 显示版本配置为「主版本.次版本.0」，并使用有效的工作流运行编号。' >&2
  exit 1
fi
series=${version%.0}
tag="apk-version-base/$series"
ref="refs/tags/$tag"

# Keep the first run number for a series across clean checkouts and workflow retries.
if git ls-remote --exit-code --refs origin "$ref" >/dev/null; then
  git fetch --no-tags origin "$ref:$ref"
  base=$(git for-each-ref --format='%(contents:subject)' "$ref")
else
  status=$?
  if [[ $status != 2 ]]; then exit "$status"; fi
  base=$run
  git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    tag -a "$tag" -m "$base"
  git push origin "$ref"
fi
if [[ ! $base =~ ^[1-9][0-9]{0,9}$ ]] || (( run < base )); then
  echo "APK 版本系列 $series 的构建起始编号无效，或此工作流运行早于该起始编号。" >&2
  exit 1
fi
printf '%s.%s\n' "$series" "$((run - base))"
