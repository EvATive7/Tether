# Tether

[English](README.md) | **简体中文** | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Español](README.es.md)

在手机上和自己电脑里的 agent 对话。手机通过 [Paseo](https://paseo.sh) 中继连到电脑上的 Paseo daemon，每个对话对应电脑上的一个 agent（Claude Code / Codex / Pi），在选定的工作区里读写文件、运行命令。

体验以 Claude 手机版为标杆：流畅、快、排版舒适。

## 现状

**Paseo 接入阶段**：真实配对、多主机连接、目录与 timeline 同步、SQLite 缓存、消息发送 / 重试、权限处理、取消、附件上传及模型配置已接入。连接真实 daemon 的 Android 真机 / 模拟器 E2E 尚待执行。

App 支持 8 种语言：英文、简体中文、繁体中文、日文、韩文、西班牙文、法文、德文。

## 设计要点

- 同一时间只在**一台电脑的一个工作区**里工作，从顶栏或侧边栏顶部切换；电脑在设置页扫码配对。
- 一个对话 = 一个 agent。对话开始后 provider 锁定，只能换模型、思考强度和权限模式。
- 只显示从本 App 或 Paseo 前台开的对话，隐藏子 agent 和后台 agent。
- 附件：图片、文件（先上传到电脑，再作为附件随消息发出）。

## 接入 Paseo 时的协议对应

| 功能 | 协议（`@getpaseo/protocol`） |
|---|---|
| 配对 | 二维码 / `#offer=` 中的 `ConnectionOfferV2`：`serverId`、`daemonPublicKeyB64`、`relay.endpoint` |
| 发消息 | `send_agent_message`（`images` 为 base64，`attachments` 含 `uploaded_file`） |
| 上传文件 | `file.upload.request` |
| 换模型 / 思考 / 模式 | `set_agent_model_request` / `set_agent_thinking_request` / `set_agent_mode_request` |
| 中断 | `cancel_agent_request` |
| 运行中再发 | `activeTurnBehavior`: `interrupt` / `steer` / `queue` |
| 正在看哪个对话 | `client_heartbeat`（`deviceType: "mobile"`） |

## 目录

```
src/app/      路由：主页（侧边栏 + 聊天）、设置、扫码、图片查看
src/i18n/     i18next 初始化、语言解析、各语言 JSON（英文为源）
src/shell/    侧边栏、聊天页外壳、电脑与工作区切换
src/chat/     消息列表、各类消息行、Markdown、输入框、附件与模型弹层
src/ui/       通用组件：按压反馈、底部弹层、提示条、触感
src/store/    zustand 状态
src/paseo/    配对、安全连接池、协议适配、运行时与 SQLite 缓存
src/theme/    颜色、字号、圆角、弹簧参数
```

## 开发

```bash
npm install
npx expo run:android      # 首次或改了原生依赖后
npx expo start --dev-client
npx tsc --noEmit && npx expo lint
```

`expo run:android` 默认装的是 debug 变体「Tether Debug」（包名 `com.evative7.tether.debug`），可以和正式版同时装在一台手机上。

只改 JS 不需要重新编译原生：装一次 debug 变体后，用 `npx expo start --dev-client` 启动并重载即可。只有在原生依赖或 config plugin（`app.json`）变化时才需要重新 `expo run:android`。release 构建本身就慢（R8、资源压缩和 PNG crunch），迭代时用 debug 变体。

## 发布

推送附注 tag `v*` 即发布：GitHub Actions 从 tag 推出版本号，跑类型检查、lint 和测试，打出签名的 release APK（仅 arm64-v8a）并附到 GitHub Release。版本号不手写，细节见 [AGENTS.md](AGENTS.md#version-management)。

仓库需要配置的 secrets：`KEYSTORE_BASE64`（release keystore 的 base64）、`KEYSTORE_PASSWORD`、`KEY_ALIAS`、`KEY_PASSWORD`。

### 坑

- **Windows 长路径**：gesture-handler 的 C++ 中间文件路径超过 260 字符，ninja 会报 `Filename longer than 260 characters`。`plugins/with-short-object-paths.js` 把每个原生模块的 C++ 中间目录挪到又短又稳定的 `~/.tcxx/<hash>`，不在 `%TEMP%` 里，存储感知 / 磁盘清理不会把它删掉导致全量重编。设 `TETHER_CXX_DIR` 可以把这个父目录放到别处。`-DCMAKE_OBJECT_PATH_MAX` 没有用（CMake 会忽略小于 128 的值），构建已经不再传它；也不要用 `subst` 映射短盘符：项目放在盘符根目录时 Expo autolinking 找不到 `package.json`，映射到上一级又会和 Gradle 缓存里的原路径冲突。对象路径里仍然包含项目路径，所以 checkout 目录别放太深——工作区路径很深时还是可能撞到上限。
- **Windows 上构建慢**：Microsoft Defender 会扫描 Gradle、CMake、Metro 写出的每个文件。排除构建目录是收益最大的一步——在管理员 PowerShell 里执行一次：

  ```powershell
  Add-MpPreference -ExclusionPath (Get-Location)
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.gradle"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.tcxx"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.paseo\worktrees"
  Add-MpPreference -ExclusionPath (Join-Path (Get-Location) '.metro-cache')
  ```

  `plugins/with-gradle-performance.js` 给 Gradle 加了内存、构建缓存和 UTF-8 输出，`metro.config.js` 把 Metro 缓存从 `%TEMP%` 挪到项目的 `.metro-cache`。release 构建每次仍会重新打包 JS：React Native 的 Gradle bundling 任务固定传 `--reset-cache`（本机约 100 秒），而缓存热的时候 `expo start` / `expo export` 只要几秒。另外 `npx expo prebuild` 会删掉 `android/app/build`，所以每次 prebuild 都要重新构建——有了 Gradle 构建缓存，这个过程约三分钟而不是七分钟。
- **Expo 预编译原生库**：日志里的 `[expo-modules-core] Ignoring prebuilt libs: built for RN 0.88.1, installed RN 0.88.2 - building from source` 表示 Expo 还没为当前 React Native 补丁版本提供预编译产物，expo-modules-core 会从源码编译。不要降级 `react-native`，升级后用 `npx expo install --check` 复查。
- **javac / Gradle 输出乱码**：GBK 控制台下编译信息可能显示为乱码。`plugins/with-gradle-performance.js` 已经给 Gradle JVM 传了 `-Dfile.encoding=UTF-8`；仍有乱码时在 `chcp 65001` 的控制台里构建，或设 `JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8`。
- **只编译手机需要的架构**：`ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android`，快很多。
- **小米手机 adb 安装**：报 `INSTALL_FAILED_USER_RESTRICTED` 时，是手机上弹出了 USB 安装确认框，需要在手机上点「继续安装」后重试 `adb install -r`。
- **无线 adb 连 Metro**：`adb reverse tcp:8081 tcp:8081`。
- **prebuild 后找不到 SDK**：`npx expo prebuild` 可能重新生成整个 `android/`，连带删掉 `android/local.properties`，Gradle 随即报 `SDK location not found`。设好 `ANDROID_HOME` 环境变量就不再依赖这个文件。
