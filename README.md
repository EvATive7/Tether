<div align="center">

<img src="assets/brand/tether-knot.svg" width="104" alt="Tether logo">

# Tether

**Your coding agents, in your pocket.**

Talk to Claude Code, Codex and Pi running on your own computer — from your phone.

[![Release](https://img.shields.io/github/v/release/EvATive7/Tether?style=flat-square&color=2F7A68)](https://github.com/EvATive7/Tether/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/EvATive7/Tether/release.yml?style=flat-square&label=build)](https://github.com/EvATive7/Tether/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Android-2F7A68?style=flat-square)](https://github.com/EvATive7/Tether/releases/latest)
[![License](https://img.shields.io/github/license/EvATive7/Tether?style=flat-square&color=555)](LICENSE)

**English** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md)

<br>

<img src="docs/screenshots/showcase.png" alt="Tether: a conversation, the model sheet, the file browser and dark mode">

</div>

<br>

## Why Tether

Your agents already live on your computer, next to your code, your tools and your credentials. Tether doesn't move them anywhere — it gives you a calm, fast window into them from your phone. Start a task on the train, approve a command from the couch, read the result over coffee.

Tether is built on [Paseo](https://paseo.sh): the Paseo daemon on your computer runs the agents, and the phone reaches it through Paseo's end-to-end encrypted relay. No port forwarding, no VPN, no cloud copy of your code.

The bar for the experience is the best chat apps out there: fluid, fast, comfortable to read.

## Features

<table>
<tr>
<td width="50%" valign="top">

### 💬 A real chat, not a terminal
Markdown, tables and code blocks render properly. Tool calls and thinking fold into a single line you can expand. Copy a reply, or select any part of it.

### 🧠 Model, thinking and permissions
Switch the model, thinking level and permission mode mid-conversation; changes apply from the next message. Approve or deny tool use right from the chat.

### 📎 Attachments
Send photos, camera shots and files. Files are uploaded to your computer first, so the agent can read them like any other file.

</td>
<td width="50%" valign="top">

### ⏩ Keep talking while it works
Choose what happens when you send during a turn: **Queue** it for later, **Steer** the running turn, or **Interrupt** and start over. Queued messages can be edited or deleted.

### 📂 Browse the workspace
Open the workspace's files read-only. Text, Markdown and images preview in the app; anything can be downloaded to your phone.

### 📊 Plan usage at a glance
See each provider's limits and reset times — on its own screen, and at the top of the model sheet. Show them as used or remaining.

</td>
</tr>
</table>

**Also:** multiple computers and workspaces · slash commands from the agent's session · conversation search and archive · light and dark themes · haptics · 8 languages (English, 简体中文, 繁體中文, 日本語, 한국어, Français, Deutsch, Español).

## Screenshots

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/screenshots/chat-light.png" width="250" alt="A conversation"><br><sub>Readable answers, folded tool calls</sub></td>
<td align="center"><img src="docs/screenshots/model-sheet.png" width="250" alt="Model sheet"><br><sub>Model, thinking and plan usage</sub></td>
<td align="center"><img src="docs/screenshots/files.png" width="250" alt="File browser"><br><sub>Browse the workspace</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/chat-dark.png" width="250" alt="Dark mode"><br><sub>Dark mode</sub></td>
<td align="center" colspan="2"><img src="docs/screenshots/plan-usage.png" width="340" alt="Plan usage"><br><sub>Plan usage, as used or remaining</sub></td>
</tr>
</table>
</div>

## Get started

1. **On your computer**, install [Paseo](https://paseo.sh) and make sure at least one agent CLI works there — [Claude Code](https://docs.anthropic.com/en/docs/claude-code), [Codex](https://github.com/openai/codex) or Pi.
2. **On your phone**, download the latest `app-release.apk` from [Releases](https://github.com/EvATive7/Tether/releases/latest) and install it.
3. **Pair them.** In Tether, open **Settings → Add computer by QR code** and scan the pairing code from Paseo, or run `paseo daemon pair` on the computer and use **Enter pairing link**.
4. Pick a workspace and say hello. 👋

> [!NOTE]
> Tether is Android-only for now. Pairing keys are kept in the phone's secure storage, and everything between the phone and the computer is end-to-end encrypted by the Paseo relay.

## How it works

```mermaid
flowchart LR
    phone["📱 Tether<br/><sub>your phone</sub>"]
    relay["🔒 Paseo relay<br/><sub>end-to-end encrypted</sub>"]
    daemon["🖥️ Paseo daemon<br/><sub>your computer</sub>"]
    agents["Claude Code · Codex · Pi<br/><sub>in your workspace</sub>"]
    phone <--> relay <--> daemon --> agents
```

- **One conversation = one agent** on that computer, working in the selected workspace. The provider is fixed once a conversation starts; the model, thinking level and permission mode can still change.
- **You work in one computer and one workspace at a time.** Switch from the top bar or the top of the conversation list.
- **Only conversations you started** — from Tether or the Paseo app — are listed. Sub-agents and background agents stay out of the way.

## FAQ

<details>
<summary><b>Does my code leave my computer?</b></summary>

Only what the agent sends to its own provider, exactly as when you use it at the desk. The relay only forwards encrypted traffic between your phone and the daemon; Tether has no server of its own.
</details>

<details>
<summary><b>Can I connect more than one computer?</b></summary>

Yes. Add as many as you like under **Settings → Computers**, give them names, and set a default workspace for each.
</details>

<details>
<summary><b>What happens if I close the app while the agent works?</b></summary>

Nothing — the agent keeps running on your computer. Open Tether again and the conversation catches up.
</details>

<details>
<summary><b>Is there an iOS version?</b></summary>

Not yet. The app is built with Expo and React Native, so an iOS build is possible, but only Android is released today.
</details>

## Development

Tether is an Expo / React Native app written in TypeScript. Building, running, the protocol mapping, releasing and known pitfalls are covered in **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**.

```bash
npm install
npx expo run:android --device --app-id com.evative7.tether.debug   # first run / native changes
npx expo start --dev-client                                         # everyday loop
npx tsc --noEmit && npx expo lint && npm test                       # before committing
```

## License

[MIT](LICENSE)
