# Tether

在手机上和自己电脑里的 agent 对话。手机通过 [Paseo](https://paseo.sh) 中继连到电脑上的 Paseo daemon，每个对话对应电脑上的一个 agent（Claude Code / Codex / Pi），在选定的工作区里读写文件、运行命令。

体验以 Claude 手机版为标杆：流畅、快、排版舒适。

## 现状

**原型阶段**：界面与交互已完成，数据全部是 mock（`src/mock/`），还没有接入 Paseo。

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
src/shell/    侧边栏、聊天页外壳、电脑与工作区切换
src/chat/     消息列表、各类消息行、Markdown、输入框、附件与模型弹层
src/ui/       通用组件：按压反馈、底部弹层、提示条、触感
src/store/    zustand 状态
src/mock/     假数据与模拟 agent
src/theme/    颜色、字号、圆角、弹簧参数
```

## 开发

```bash
npm install
npx expo run:android      # 首次或改了原生依赖后
npx expo start --dev-client
npx tsc --noEmit && npx expo lint
```
