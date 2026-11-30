# 发布指南

知新 (ZFeed) 的正式包由 GitHub Actions 工作流 [`.github/workflows/build.yaml`](../.github/workflows/build.yaml) 生成。Android 在 Ubuntu 上 `expo prebuild` + Gradle 打 APK；iOS 在 `xcode-27` 上 prebuild + 无签名 `xcodebuild` 打 IPA。**不要事先 `git tag`**：tag 和 GitHub Release 由工作流在产物上传成功后创建。

不依赖 `EXPO_TOKEN`、Firebase、Sentry。远程遥测默认关闭。

## 发一版（推荐流程）

1. 确认 `main` 干净，且 [CI](https://github.com/mcxen/ZFeed/actions/workflows/ci.yml) 已通过（`npm run check`）。
2. **同步改两个版本号**：
   - `package.json` → `version`
   - `app.json` → `expo.version`（必须与上面相同）
   - `app.json` → `expo.android.versionCode`（每次正式包 +1）
3. 提交并推送 `main`，例如：

   ```bash
   git add package.json app.json
   git commit -m "chore(release): bump version to 0.0.2"
   git push origin main
   ```

4. 等这次 push 的 **CI** 变绿（Biome / 测试失败会挡合并，但 Release 工作流只跑 `tsc`，仍建议先绿再发）。
5. 打开 **Actions → Build Android + iOS and Release → Run workflow**：
   - 分支：`main`
   - `build_mode`：`release`
   - `publish_release`：`true`（直接公开；`false` 则先出草稿）
6. 等待约 **30–35 分钟**（Android 最慢）。成功后会出现：
   - tag：`v<version>`（例如 `v0.0.2`）
   - Release：https://github.com/mcxen/ZFeed/releases/tag/v0.0.2

只打临时包、不发版时，选 `build_mode=build`，可在任意分支运行，产物在本次 run 的 Artifacts（保留 7 天）。

## 不要做的事

- 不要先 `git tag vX.Y.Z && git push --tags` 再跑工作流。tag 应由 `gh release create` 在产物就绪后打上。
- 不要只改 `package.json` 或只改 `app.json`。两者不一致时 `release` 模式会直接失败。
- 不要用已占用的版本号发新包。若 tag/Release 已存在，工作流会 **覆盖附件**，不会升版本。
- 不要把 Cookie、Token、真实账号写进 changelog 或截图。

## 产物

文件名以 `zfeed-v<version>-` 为前缀。

| 文件 | 说明 |
| --- | --- |
| `zfeed-v<version>-arm64-v8a.apk` | Android 主力包，绝大多数手机下这个 |
| `zfeed-v<version>-compat-armeabi-v7a.apk` | 32 位 ARM |
| `zfeed-v<version>-compat-x86.apk` | 32 位 x86 模拟器 |
| `zfeed-v<version>-compat-x86_64.apk` | 64 位 x86 模拟器 |
| `zfeed-v<version>-unsigned.ipa` | 未签名 iOS，需 SideStore / AltStore / 自签 |
| `altstore-source.json` | 侧载订阅源 |
| `SHA256SUMS.txt` | 校验和 |

AltStore / SideStore 源（正式 Release 公开后）：

```text
https://github.com/mcxen/ZFeed/releases/latest/download/altstore-source.json
```

## 工作流在干什么

| Job | Runner | 做什么 |
| --- | --- | --- |
| Verify source | ubuntu | `release` 时核对版本号；再 `npm ci` + `tsc` |
| Build Android APKs | ubuntu | JDK 17、仓库自带 SDK、`npx expo prebuild --platform android`、`assembleRelease` |
| Build unsigned iOS IPA | xcode-27 | prebuild、`pod install`、无签名 xcodebuild、`strip-ios-app.py` |
| Create GitHub Release | ubuntu | 仅 `build_mode=release`；上传附件并（可选）公开 |

全量 `npm run check` 由 [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) 在 PR 和 `main` push 时跑，不必在发版工作流里再跑一遍。

本地生成 AltStore 源（可选）：

```bash
python3 scripts/generate-altstore-source.py \
  --ipa "/path/to/zfeed-v<version>-unsigned.ipa" \
  --output /tmp/altstore-source.json \
  --repository mcxen/ZFeed \
  --commit "$(git rev-parse HEAD)" \
  --date YYYY-MM-DD
```

## 常见失败

| 现象 | 处理 |
| --- | --- |
| CI 红：Biome import / format | 本地 `npx biome check --write .` 后推送 |
| CI 红：测试断言 persist `version` | 改了 `useSettingsStore` 的 persist version 后，同步改测试期望 |
| Release：`package.json` 与 `app.json` 版本不一致 | 对齐后再跑 |
| Android Gradle 找不到 SDK | 工作流已写 `android/local.properties`；本地需 `ANDROID_HOME` |
| iOS xcodebuild 失败 | 看 job 日志里的 `error:` / `fatal:`；不要要求 Sentry source map |
| 构建约 30 分钟 | 正常，上游同类 job 也是这个量级 |

临时网络失败可在同一 run 上 **Re-run failed jobs**。改了代码必须 **重新 Run workflow**，重跑旧 run 仍用旧 commit。

## PR 预览包

维护者可在 PR 评论 `/build`、`/build-ios`、`/build-all`，或手动跑 **PR Preview Build (ChatOps)**。需要仓库写权限，产物保留 7 天。详见 [`.github/workflows/pr-build.yml`](../.github/workflows/pr-build.yml)。

## 本地未签名 IPA

```bash
bash scripts/build-unsigned-ipa.sh
```

会在仓库根目录生成 `zfeed-v<当前 version>-unsigned.ipa`。
