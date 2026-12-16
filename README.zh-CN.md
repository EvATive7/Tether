<div align="center">

<img src="assets/brand/tether-knot.svg" width="104" alt="Tether logo">

# Tether

**一个真正好用的 Paseo 手机客户端。**

在手机上和电脑里的编程 agent 对话，Paseo 能跑的 agent 都能用。

[![Release](https://img.shields.io/github/v/release/EvATive7/Tether?style=flat-square&color=2F7A68)](https://github.com/EvATive7/Tether/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/EvATive7/Tether/release.yml?style=flat-square&label=build)](https://github.com/EvATive7/Tether/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Android-2F7A68?style=flat-square)](https://github.com/EvATive7/Tether/releases/latest)
[![License](https://img.shields.io/github/license/EvATive7/Tether?style=flat-square&color=555)](LICENSE)

[English](README.md) · **简体中文** · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md)

<br>

<img src="docs/screenshots/showcase.png" alt="Tether：对话、模型面板、文件浏览和深色模式">

</div>

<br>

## Tether 是什么？

[Paseo](https://paseo.sh) 在你的电脑上运行编程 agent，Claude Code、Codex、Gemini、Pi，以及它支持的其他任何 provider，并让你随时随地连过去。难的部分它都做好了：运行 agent、管理工作区、通过端到端加密的中继把手机连上电脑。

但它自带的手机版在手机上很难用。**Tether 是同一个 Paseo 的另一个前端：** 电脑那边什么都不用改，手机上换成一个专门为手机设计的应用。滚动流畅、排版舒服、抽屉和手势顺手，对话读起来就像对话。

电脑上除了 Paseo 不用装别的。Tether 直接和你现有的 daemon 配对，看到的是同一批 agent。

## 功能

<table>
<tr>
<td width="50%" valign="top">

### 💬 是对话，不是终端
Markdown、表格、代码块都好好渲染。工具调用和思考过程折叠成一行，想看再展开。回复可以整段复制，也可以选取任意部分。

### 🧠 模型、思考与权限
对话中途也能切换模型、思考强度和权限模式，从下一条消息开始生效。agent 要用工具时，直接在对话里批准或拒绝。

### 📎 附件
发照片、现拍的照片和文件。文件先上传到你的电脑，agent 像读普通文件一样读取。

</td>
<td width="50%" valign="top">

### ⏩ agent 干活时照样能说话
运行中发送消息时怎么办由你定：**排队**到本轮结束、**插话**加入当前这一轮，或者**打断**重新开始。排队中的消息可以编辑或删除。

### 📂 浏览工作区
只读浏览工作区里的文件。文本、Markdown 和图片直接在应用里预览，任何文件都能下载到手机。

### 📊 额度一目了然
各 provider 的额度和重置时间，有单独的页面，也显示在模型面板顶部。可以按已用或剩余显示。

</td>
</tr>
</table>

**还有：** 在子 agent 面板中查看委派任务 · 点击本地文件和图片链接即可预览，远程图片也会直接显示在对话中 · Android 上两秒内再次按返回键即可退出 · 多台电脑和多个工作区 · agent 会话里的斜杠命令 · 对话搜索与归档 · 浅色和深色主题 · 触感反馈 · 8 种语言（English、简体中文、繁體中文、日本語、한국어、Français、Deutsch、Español）。

## 截图

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/screenshots/chat-light.png" width="250" alt="对话"><br><sub>好读的回复，折叠的工具调用</sub></td>
<td align="center"><img src="docs/screenshots/model-sheet.png" width="250" alt="模型面板"><br><sub>模型、思考强度与额度</sub></td>
<td align="center"><img src="docs/screenshots/files.png" width="250" alt="文件浏览"><br><sub>浏览工作区</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/chat-dark.png" width="250" alt="深色模式"><br><sub>深色模式</sub></td>
<td align="center" colspan="2"><img src="docs/screenshots/plan-usage.png" width="340" alt="额度"><br><sub>额度，可按已用或剩余显示</sub></td>
</tr>
</table>
</div>

<sub>截图为英文界面。</sub>

## 开始使用

1. **在电脑上**安装 [Paseo](https://paseo.sh)，配好它支持的任意一个 agent provider。
2. **在手机上**从 [Releases](https://github.com/EvATive7/Tether/releases/latest) 下载最新的 `app-release.apk` 并安装。
3. **配对。** 在 Tether 里打开 **设置 → 扫码添加电脑**，扫描 Paseo 给出的配对码；或者在电脑上运行 `paseo daemon pair`，再用 **输入配对链接**。
4. 选一个工作区，打个招呼。👋

> [!NOTE]
> Tether 目前只有 Android 版。配对密钥保存在手机的安全存储里，手机和电脑之间的所有通信都经过 Paseo 中继端到端加密。

## 工作原理

```mermaid
flowchart LR
    phone["📱 Tether<br/><sub>你的手机</sub>"]
    relay["🔒 Paseo 中继<br/><sub>端到端加密</sub>"]
    daemon["🖥️ Paseo daemon<br/><sub>你的电脑</sub>"]
    agents["任意 Paseo agent<br/><sub>Claude Code · Codex · Gemini · Pi · …</sub>"]
    phone <--> relay <--> daemon --> agents
```

- **一个对话 = 电脑上的一个 agent**，在选定的工作区里干活。对话开始后 provider 就固定了，模型、思考强度和权限模式仍然可以改。
- **同一时间在一台电脑的一个工作区里工作。** 从顶栏或对话列表顶部切换。
- **只列出你自己发起的对话**（来自 Tether 或 Paseo 应用），子 agent 和后台 agent 不会来打扰。

## 常见问题

<details>
<summary><b>Tether 是 Paseo 官方的应用吗？</b></summary>

不是。Tether 是一个独立的客户端，通过 Paseo 公开的协议和它通信。Paseo 负责运行 agent，Tether 只是让你在手机上用得更舒服。Paseo 自己的应用照样可以同时用。
</details>

<details>
<summary><b>支持哪些 agent？</b></summary>

你的 Paseo daemon 能跑什么，Tether 就能用什么。provider、模型、思考强度和权限模式都以 daemon 上报的为准，Paseo 新增的 provider 不用更新应用就会出现在 Tether 里。
</details>

<details>
<summary><b>我的代码会离开电脑吗？</b></summary>

只有 agent 发给它自己的 provider 的内容，和你坐在电脑前用它时完全一样。中继只在手机和 daemon 之间转发加密流量，Tether 没有自己的服务器。
</details>

<details>
<summary><b>能连多台电脑吗？</b></summary>

能。在 **设置 → 电脑** 里想加几台加几台，可以改名，也可以给每台设默认工作区。
</details>

<details>
<summary><b>agent 干活时我把应用关了会怎样？</b></summary>

不会怎样，agent 在你电脑上继续跑。重新打开 Tether，对话会自动补上。
</details>

<details>
<summary><b>有 iOS 版吗？</b></summary>

暂时没有。应用用 Expo 和 React Native 开发，技术上可以出 iOS 版，但目前只发布 Android 版。
</details>

## 开发

Tether 是用 TypeScript 写的 Expo / React Native 应用。编译运行、协议映射、发版流程和已知的坑都在 **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**（英文）。

```bash
npm install
npx expo run:android --device --app-id com.evative7.tether.debug   # 首次运行 / 原生改动后
npx expo start --dev-client                                         # 日常开发
npx tsc --noEmit && npx expo lint && npm test                       # 提交前
```

## 许可证

[MIT](LICENSE)
