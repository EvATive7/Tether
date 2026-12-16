<div align="center">

<img src="assets/brand/tether-knot.svg" width="104" alt="Tether logo">

# Tether

**A mobile app for Paseo that is a joy to use.**

Chat with the coding agents on your computer — any agent Paseo can run — from your phone.

[![Release](https://img.shields.io/github/v/release/EvATive7/Tether?style=flat-square&color=2F7A68)](https://github.com/EvATive7/Tether/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/EvATive7/Tether/release.yml?style=flat-square&label=build)](https://github.com/EvATive7/Tether/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Android-2F7A68?style=flat-square)](https://github.com/EvATive7/Tether/releases/latest)
[![License](https://img.shields.io/github/license/EvATive7/Tether?style=flat-square&color=555)](LICENSE)

**English** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md)

<br>

<img src="docs/screenshots/showcase.png" alt="Tether: a conversation, the model sheet, the file browser and dark mode">

</div>

<br>

## What is Tether?

[Paseo](https://paseo.sh) runs coding agents on your computer — Claude Code, Codex, Gemini, Pi and any other provider it supports — and lets you reach them from anywhere. It does the hard parts well: running the agents, managing workspaces, and connecting your phone through an end-to-end encrypted relay.

Its own mobile app, though, is hard to use on a phone. **Tether is a different front end for the same Paseo:** your computer stays exactly as it is, and your phone gets an app designed only for the phone — fluid scrolling, comfortable typography, sheets and gestures, and a chat that reads like a chat.

Nothing to install on the computer beyond Paseo itself; Tether pairs with your existing daemon and sees the same agents.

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

**Also:** follow delegated work in the Subagents panel · tap local file and image links to preview them, and see remote images inline · press Back again within two seconds to exit on Android · multiple computers and workspaces · slash commands from the agent's session · conversation search and archive · light and dark themes · haptics · 8 languages (English, 简体中文, 繁體中文, 日本語, 한국어, Français, Deutsch, Español).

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

1. **On your computer**, install [Paseo](https://paseo.sh) and set up any agent provider it supports.
2. **On your phone**, download the latest `app-release.apk` from [Releases](https://github.com/EvATive7/Tether/releases/latest) and install it. Tether checks for new releases when it starts and tells you when one is out.
3. **Pair them.** In Tether, open **Settings → Add computer by QR code** and scan the pairing code from Paseo, or run `paseo daemon pair` on the computer and use **Enter pairing link**. Tapping a `paseo://pair` link on the phone also opens Tether's pairing screen.
4. Pick a workspace — or open any folder on the computer as a new one — and say hello. 👋

> [!NOTE]
> Tether is Android-only for now. Pairing keys are kept in the phone's secure storage, and everything between the phone and the computer is end-to-end encrypted by the Paseo relay.

## How it works

```mermaid
flowchart LR
    phone["📱 Tether<br/><sub>your phone</sub>"]
    relay["🔒 Paseo relay<br/><sub>end-to-end encrypted</sub>"]
    daemon["🖥️ Paseo daemon<br/><sub>your computer</sub>"]
    agents["Any Paseo agent<br/><sub>Claude Code · Codex · Gemini · Pi · …</sub>"]
    phone <--> relay <--> daemon --> agents
```

- **One conversation = one agent** on that computer, working in the selected workspace. The provider is fixed once a conversation starts; the model, thinking level and permission mode can still change.
- **You work in one computer and one workspace at a time.** Switch from the top of the conversation list or from a new chat. Long-press a workspace there to pin, rename or archive it; pins are shared with Paseo. Tap **+** to open a folder on the computer as a workspace.
- **Only conversations you started** — from Tether or the Paseo app — are listed. Sub-agents and background agents stay out of the way.

## FAQ

<details>
<summary><b>Is Tether the official Paseo app?</b></summary>

No. Tether is an independent client that talks to Paseo through its public protocol. Paseo runs your agents; Tether is just a nicer way to talk to them from a phone. You can keep using Paseo's own apps side by side.
</details>

<details>
<summary><b>Which agents does it work with?</b></summary>

Whatever your Paseo daemon runs. Tether lists the providers, models, thinking levels and permission modes the daemon reports, so a provider added to Paseo shows up in Tether without an app update. Agent profiles you set up in Paseo appear at the top of the provider list in a new chat and fill in the provider, model, thinking level and permission mode in one tap.
</details>

<details>
<summary><b>Does my code leave my computer?</b></summary>

Only what the agent sends to its own provider, exactly as when you use it at the desk. The relay only forwards encrypted traffic between your phone and the daemon; Tether has no server of its own.
</details>

<details>
<summary><b>Can I connect more than one computer?</b></summary>

Yes. Add as many as you like under **Settings → Computers**, where you can also see their details, rename them or remove them.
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
