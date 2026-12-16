<div align="center">

<img src="assets/brand/tether-knot.svg" width="104" alt="Tether logo">

# Tether

**一個真正好用的 Paseo 手機客戶端。**

在手機上和電腦裡的程式 agent 對話，Paseo 能跑的 agent 都能用。

[![Release](https://img.shields.io/github/v/release/EvATive7/Tether?style=flat-square&color=2F7A68)](https://github.com/EvATive7/Tether/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/EvATive7/Tether/release.yml?style=flat-square&label=build)](https://github.com/EvATive7/Tether/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Android-2F7A68?style=flat-square)](https://github.com/EvATive7/Tether/releases/latest)
[![License](https://img.shields.io/github/license/EvATive7/Tether?style=flat-square&color=555)](LICENSE)

[English](README.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md)

<br>

<img src="docs/screenshots/showcase.png" alt="Tether：對話、模型面板、檔案瀏覽與深色模式">

</div>

<br>

## Tether 是什麼？

[Paseo](https://paseo.sh) 在你的電腦上執行程式 agent，Claude Code、Codex、Gemini、Pi，以及它支援的其他任何 provider，並讓你隨時隨地連過去。困難的部分它都做好了：執行 agent、管理工作區、透過端對端加密的中繼把手機連上電腦。

但它內建的手機版在手機上很難用。**Tether 是同一個 Paseo 的另一個前端：** 電腦那邊什麼都不用改，手機上換成一個專為手機設計的應用程式。捲動流暢、排版舒服、面板和手勢順手，對話讀起來就像對話。

電腦上除了 Paseo 不用另外安裝任何東西。Tether 直接和你現有的 daemon 配對，看到的是同一批 agent。

## 功能

<table>
<tr>
<td width="50%" valign="top">

### 💬 是對話，不是終端機
Markdown、表格、程式碼區塊都會好好渲染。工具呼叫和思考過程收合成一行，想看再展開。回覆可以整段複製，也可以選取任意部分。

### 🧠 模型、思考與權限
對話中途也能切換模型、思考強度和權限模式，從下一則訊息開始生效。agent 要使用工具時，直接在對話裡核准或拒絕。

### 📎 附件
傳送照片、現拍照片和檔案。檔案會先上傳到你的電腦，agent 像讀一般檔案一樣讀取。

</td>
<td width="50%" valign="top">

### ⏩ agent 工作時照樣能說話
執行中傳送訊息時怎麼處理由你決定：**排隊**到本輪結束、**插話**加入目前這一輪，或者**打斷**重新開始。排隊中的訊息可以編輯或刪除。

### 📂 瀏覽工作區
唯讀瀏覽工作區裡的檔案。文字、Markdown 和圖片直接在應用程式裡預覽，任何檔案都能下載到手機。

### 📊 額度一目了然
各 provider 的額度和重設時間，有獨立的頁面，也顯示在模型面板頂部。可以依已用或剩餘顯示。

</td>
</tr>
</table>

**還有：** 在子 agent 面板查看委派工作 · 點選本機檔案和圖片連結即可預覽，遠端圖片也會直接顯示在對話中 · Android 上兩秒內再次按返回鍵即可退出 · 多台電腦和多個工作區 · agent 工作階段裡的斜線指令 · 對話搜尋與封存 · 淺色和深色主題 · 觸覺回饋 · 8 種語言（English、简体中文、繁體中文、日本語、한국어、Français、Deutsch、Español）。

## 截圖

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/screenshots/chat-light.png" width="250" alt="對話"><br><sub>好讀的回覆，收合的工具呼叫</sub></td>
<td align="center"><img src="docs/screenshots/model-sheet.png" width="250" alt="模型面板"><br><sub>模型、思考強度與額度</sub></td>
<td align="center"><img src="docs/screenshots/files.png" width="250" alt="檔案瀏覽"><br><sub>瀏覽工作區</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/chat-dark.png" width="250" alt="深色模式"><br><sub>深色模式</sub></td>
<td align="center" colspan="2"><img src="docs/screenshots/plan-usage.png" width="340" alt="額度"><br><sub>額度，可依已用或剩餘顯示</sub></td>
</tr>
</table>
</div>

<sub>截圖為英文介面。</sub>

## 開始使用

1. **在電腦上**安裝 [Paseo](https://paseo.sh)，設定好它支援的任一個 agent provider。
2. **在手機上**從 [Releases](https://github.com/EvATive7/Tether/releases/latest) 下載最新的 `app-release.apk` 並安裝。
3. **配對。** 在 Tether 裡開啟 **設定 → 掃描 QR Code 新增電腦**，掃描 Paseo 提供的配對碼；或者在電腦上執行 `paseo daemon pair`，再使用 **輸入配對連結**。
4. 選一個工作區，打聲招呼。👋

> [!NOTE]
> Tether 目前只有 Android 版。配對金鑰保存在手機的安全儲存空間裡，手機和電腦之間的所有通訊都經過 Paseo 中繼端對端加密。

## 運作方式

```mermaid
flowchart LR
    phone["📱 Tether<br/><sub>你的手機</sub>"]
    relay["🔒 Paseo 中繼<br/><sub>端對端加密</sub>"]
    daemon["🖥️ Paseo daemon<br/><sub>你的電腦</sub>"]
    agents["任何 Paseo agent<br/><sub>Claude Code · Codex · Gemini · Pi · …</sub>"]
    phone <--> relay <--> daemon --> agents
```

- **一個對話 = 電腦上的一個 agent**，在選定的工作區裡工作。對話開始後 provider 就固定了，模型、思考強度和權限模式仍然可以更改。
- **同一時間在一台電腦的一個工作區裡工作。** 從頂部列或對話清單頂部切換。
- **只列出你自己發起的對話**（來自 Tether 或 Paseo 應用程式），子 agent 和背景 agent 不會來打擾。

## 常見問題

<details>
<summary><b>Tether 是 Paseo 官方的應用程式嗎？</b></summary>

不是。Tether 是一個獨立的客戶端，透過 Paseo 公開的協定和它通訊。Paseo 負責執行 agent，Tether 只是讓你在手機上用得更舒服。Paseo 自己的應用程式照樣可以同時使用。
</details>

<details>
<summary><b>支援哪些 agent？</b></summary>

你的 Paseo daemon 能執行什麼，Tether 就能用什麼。provider、模型、思考強度和權限模式都以 daemon 回報的為準，Paseo 新增的 provider 不必更新應用程式就會出現在 Tether 裡。
</details>

<details>
<summary><b>我的程式碼會離開電腦嗎？</b></summary>

只有 agent 傳給它自己 provider 的內容，和你坐在電腦前使用時完全一樣。中繼只在手機和 daemon 之間轉送加密流量，Tether 沒有自己的伺服器。
</details>

<details>
<summary><b>可以連接多台電腦嗎？</b></summary>

可以。在 **設定 → 電腦** 裡想加幾台就加幾台，可以改名，也可以替每台設定預設工作區。
</details>

<details>
<summary><b>agent 工作時我把應用程式關了會怎樣？</b></summary>

不會怎樣，agent 在你的電腦上繼續執行。重新打開 Tether，對話會自動補上。
</details>

<details>
<summary><b>有 iOS 版嗎？</b></summary>

暫時沒有。應用程式以 Expo 和 React Native 開發，技術上可以推出 iOS 版，但目前只發布 Android 版。
</details>

## 開發

Tether 是以 TypeScript 撰寫的 Expo / React Native 應用程式。編譯執行、協定對應、發版流程和已知的坑都在 **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**（英文）。

```bash
npm install
npx expo run:android --device --app-id com.evative7.tether.debug   # 首次執行 / 原生變更後
npx expo start --dev-client                                         # 日常開發
npx tsc --noEmit && npx expo lint && npm test                       # 提交前
```

## 授權

[MIT](LICENSE)
