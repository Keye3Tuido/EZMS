# EZMS 安卓版

支持 Android 10 及以上的手机和平板。应用启动后访问 `https://ezms.keye3tuido.site/?direct`，首次使用需要联网。已有缓存时，启动便打开最近一次完整缓存。联网启动、回到应用前台、网络恢复时，应用会在后台检查更新。应用在前台每五分钟也会检查一次。后台将发布清单上的新版网页和资源全部校验并保存后，如果当前页面是旧版，左下角会出现「新版已下载」和「刷新」。点击后重新载入当前页面，下次启动也会使用新版缓存。

GitHub Actions 在发布网页时会生成 `ezms-release.txt`，列出网页与同站静态资源的 SHA-256 校验值。后台下载遇到新旧资源混杂或资源缺失时，应用保留上一次完整缓存，下次检查时再试。站点需要发布该清单才能建立和更新离线缓存。

## 发布

推送到 `main` 后，GitHub Actions 自动构建签名 APK，组装站点并部署到 GitHub Pages。页脚的「下载安卓版 APK」始终指向站点根目录的 `ezms.apk`。安装包的版本号跟随工作流运行编号。每次发布沿用同一签名密钥，已安装的用户可以直接覆盖更新。

首次启用时，在仓库的 Settings → Pages 将发布源设为 GitHub Actions，保留域名 `ezms.keye3tuido.site`。在 Settings → Environments 的 `android-signing` 环境配置 `EZMS_ANDROID_RELEASE_KEY_BASE64` 和 `EZMS_ANDROID_RELEASE_CERT_BASE64`，值分别为 `key.pk8` 和 `cert.pem` 的 Base64 内容。此环境只允许 `main` 分支使用。构建将签名文件写入 GitHub 运行器的临时目录，任务步骤结束时清理。

## 本地验证

网页发布和 APK 签名均在 GitHub Actions 完成。手动验证签名构建时，准备 JDK、Android SDK Platform 35 和 Build-Tools 35.0.0，并用 `EZMS_SIGNING_DIR` 显式指定已有 `key.pk8` 和 `cert.pem` 的目录。运行 `./android/build.sh` 会生成 `build/ezms.apk`。运行 `./scripts/build-site.sh` 会用 Python 3 生成完整发布目录 `_site/`。可以通过 `ANDROID_HOME` 指定 SDK 目录，也可以在命令后加上自定义输出路径。

使用 JDK 17 或以上版本可运行缓存回归测试。

```sh
test_dir=$(mktemp -d)
javac -d "$test_dir" android/SiteCache.java android/SiteCacheTest.java
java -cp "$test_dir" site.keye3tuido.ezms.SiteCacheTest
rm -rf "$test_dir"
```
