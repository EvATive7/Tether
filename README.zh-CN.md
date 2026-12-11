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

## 发布

推送附注 tag `v*` 即发布：GitHub Actions 从 tag 推出版本号，跑类型检查、lint 和测试，打出签名的 release APK（仅 arm64-v8a）并附到 GitHub Release。版本号不手写，细节见 [AGENTS.md](AGENTS.md#version-management)。

仓库需要配置的 secrets：`KEYSTORE_BASE64`（release keystore 的 base64）、`KEYSTORE_PASSWORD`、`KEY_ALIAS`、`KEY_PASSWORD`。

### 坑

- **Windows 长路径**：gesture-handler 的 C++ 中间文件路径超过 260 字符，ninja 会报 `Filename longer than 260 characters`。`plugins/with-short-object-paths.js` 给 CMake 传 `-DCMAKE_OBJECT_PATH_MAX=80`，让超长的中间文件名改用哈希短名（Ninja 只拿中间文件名本身和这个值比较，设 200 不生效）。不要用 `subst` 映射短盘符：项目放在盘符根目录时 Expo autolinking 找不到 `package.json`，映射到上一级又会和 Gradle 缓存里的原路径冲突。
- **只编译手机需要的架构**：`ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android`，快很多。
- **小米手机 adb 安装**：报 `INSTALL_FAILED_USER_RESTRICTED` 时，是手机上弹出了 USB 安装确认框，需要在手机上点「继续安装」后重试 `adb install -r`。
- **无线 adb 连 Metro**：`adb reverse tcp:8081 tcp:8081`。
- **prebuild 后找不到 SDK**：`npx expo prebuild` 可能重新生成整个 `android/`，连带删掉 `android/local.properties`，Gradle 随即报 `SDK location not found`。设好 `ANDROID_HOME` 环境变量就不再依赖这个文件。
