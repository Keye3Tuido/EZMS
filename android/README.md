# EZMS 安卓版

支持 Android 10 及以上的手机和平板。应用启动后访问 `https://ezms.keye3tuido.site/?direct`，首次使用需要联网。已有缓存时，启动便打开最近一次完整缓存。联网启动、回到应用前台、网络恢复时，应用会在后台检查更新。应用在前台每小时也会检查一次。后台将发布清单上的新版网页和资源全部校验并保存后，如果当前页面是旧版，左下角会显示「新版页面已更新」。选择「刷新」并确认放弃当前页面进度后，应用会用新版缓存重新加载页面。下次启动也会使用新版缓存。

应用先从 `ezms-site-version.txt` 读取网页版本。版本变化或本地还没有缓存时，再读取 `ezms-release.txt` 的资源清单和 SHA-256 校验值，只下载缺失或改动的资源。应用只有在整个版本校验通过并完整替换旧缓存后才提示刷新。下载中断时保留上一次完整缓存，下次检查重新下载需要更新的资源。读取本地缓存时也会验证其完整性，残缺缓存会在联网后重建。GitHub Actions 会随网页发布这两个文件。

应用通过 `ezms-apk-version.txt` 检查 APK 版本。发布版本高于已安装版本时会提示更新。用户点击页脚的下载链接时，应用先下载对应版本的 `ezms-<版本号>.apk`。发布切换期间，如果旧编号的地址返回 404，应用会通过固定地址 `ezms.apk` 自动重试一次。应用先检查 APK 的实际版本，达到点击下载时的目标版本后才会保存到下载目录。固定地址仍提供旧包时，应用提示稍后重试。重试成功并保存后，通知栏会保留下载完成通知。Android 13 及以上首次手动下载时会请求通知权限。未授权时仍可下载，重试完成后会显示短提示。

## 发布

推送到 `main` 后，GitHub Actions 会部署网页。工作流将当前 `android/` 与线上 APK 对应的目录内容比较。有变更时构建并发布新的签名 APK。仅更新网页时，工作流沿用线上 APK 文件和版本号。站点同时保留按版本命名的 APK 和固定下载地址 `ezms.apk`。新 APK 沿用同一签名密钥，已安装的用户可以直接覆盖更新。

在 `AndroidManifest.xml` 的 `android:versionName` 中填写新的前两位，第三位保留 `0`。GitHub Actions 会为每个系列创建一个 `apk-version-base/<主版本>.<次版本>` 标签，记录该系列的首个构建编号。首个构建显示 `.0`，后续有 Android 改动时，第三位按工作流运行编号递增，期间如果只部署过网页，下一次 APK 版本可能跳号。同一次运行重试仍使用原版本。标签用于保留计数起点。应用检查更新所用的内部版本号始终是完整的工作流运行编号。

首次启用时，在仓库的 Settings → Pages 将发布源设为 GitHub Actions，保留域名 `ezms.keye3tuido.site`。在 Settings → Environments 的 `android-signing` 环境配置 `EZMS_ANDROID_RELEASE_KEY_BASE64` 和 `EZMS_ANDROID_RELEASE_CERT_BASE64`，值分别为 `key.pk8` 和 `cert.pem` 的 Base64 内容。此环境只允许 `main` 分支使用。构建将签名文件写入 GitHub 运行器的临时目录，任务步骤结束时清理。

## 本地验证

网页发布和 APK 签名均在 GitHub Actions 完成。手动验证签名构建时，准备 JDK、Android SDK Platform 35 和 Build-Tools 35.0.0，并用 `EZMS_SIGNING_DIR` 显式指定已有 `key.pk8` 和 `cert.pem` 的目录。运行 `./android/build.sh` 会生成 `build/ezms.apk`。运行 `./scripts/build-site.sh` 会用 Python 3 生成完整发布目录 `_site/`。可以通过 `ANDROID_HOME` 指定 SDK 目录，也可以在命令后加上自定义输出路径。

使用 JDK 17 或以上版本可运行网页缓存和 APK 更新回归测试。

```sh
test_dir=$(mktemp -d)
javac -d "$test_dir" android/{SiteCache,SiteCacheTest,ApkUpdate,ApkUpdateTest}.java
java -cp "$test_dir" site.keye3tuido.ezms.SiteCacheTest
java -cp "$test_dir" site.keye3tuido.ezms.ApkUpdateTest
rm -rf "$test_dir"
```
