# Tether

[English](README.md) | [简体中文](README.zh-CN.md) | **繁體中文** | [日本語](README.ja.md) | [한국어](README.ko.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Español](README.es.md)

在手機上和自己電腦裡的 agent 對話。手機透過 [Paseo](https://paseo.sh) 中繼連到電腦上的 Paseo daemon，每個對話對應電腦上的一個 agent（Claude Code / Codex / Pi），在選定的工作區裡讀寫檔案、執行指令。

體驗以 Claude 手機版為標竿：流暢、快速、排版舒適。

## 現況

**Paseo 接入階段**：真實配對、多主機連線、目錄與 timeline 同步、SQLite 快取、訊息傳送 / 重試、權限處理、取消、附件上傳及模型設定皆已接入。連接真實 daemon 的 Android 實機 / 模擬器 E2E 尚待執行。

App 支援 8 種語言：英文、簡體中文、繁體中文、日文、韓文、西班牙文、法文、德文。

## 設計重點

- 同一時間只在**一台電腦的一個工作區**裡工作，從頂列或側邊欄頂端切換；電腦在設定頁掃描 QR Code 配對。
- 一個對話 = 一個 agent。對話開始後 provider 鎖定，只能更換模型、思考強度與權限模式。
- 只顯示從本 App 或 Paseo 前景開啟的對話，隱藏子 agent 與背景 agent。
- 附件：圖片、檔案（先上傳到電腦，再作為附件隨訊息送出）。

## 接入 Paseo 時的協議對應

| 功能 | 協議（`@getpaseo/protocol`） |
|---|---|
| 配對 | QR Code / `#offer=` 中的 `ConnectionOfferV2`：`serverId`、`daemonPublicKeyB64`、`relay.endpoint` |
| 傳送訊息 | `send_agent_message`（`images` 為 base64，`attachments` 含 `uploaded_file`） |
| 上傳檔案 | `file.upload.request` |
| 更換模型 / 思考 / 模式 | `set_agent_model_request` / `set_agent_thinking_request` / `set_agent_mode_request` |
| 中斷 | `cancel_agent_request` |
| 執行中再傳 | `activeTurnBehavior`: `interrupt` / `steer` / `queue` |
| 正在看哪個對話 | `client_heartbeat`（`deviceType: "mobile"`） |

## 目錄

```
src/app/      路由：主頁（側邊欄 + 聊天）、設定、掃描、圖片檢視
src/i18n/     i18next 初始化、語言解析、各語言 JSON（英文為來源）
src/shell/    側邊欄、聊天頁外殼、電腦與工作區切換
src/chat/     訊息列表、各類訊息列、Markdown、輸入框、附件與模型彈層
src/ui/       通用元件：按壓回饋、底部彈層、提示條、觸覺
src/store/    zustand 狀態
src/paseo/    配對、安全連線池、協議適配、執行環境與 SQLite 快取
src/theme/    顏色、字級、圓角、彈簧參數
```

## 開發

```bash
npm install
npx expo run:android      # 首次或改了原生相依後
npx expo start --dev-client
npx tsc --noEmit && npx expo lint
```

`expo run:android` 預設安裝的是 debug 變體「Tether Debug」（套件名 `com.evative7.tether.debug`），可以和正式版同時裝在一台手機上。

## 發佈

推送附註 tag `v*` 即發佈：GitHub Actions 從 tag 推出版本號，執行型別檢查、lint 與測試，打出簽章的 release APK（僅 arm64-v8a）並附加到 GitHub Release。版本號不手寫，細節見 [AGENTS.md](AGENTS.md#version-management)。

倉庫需要設定的 secrets：`KEYSTORE_BASE64`（release keystore 的 base64）、`KEYSTORE_PASSWORD`、`KEY_ALIAS`、`KEY_PASSWORD`。

### 坑

- **Windows 長路徑**：gesture-handler 的 C++ 中間檔路徑超過 260 字元，ninja 會報 `Filename longer than 260 characters`。`plugins/with-short-object-paths.js` 給 CMake 傳 `-DCMAKE_OBJECT_PATH_MAX=80`，讓超長的中間檔名改用雜湊短名（Ninja 只拿中間檔名本身和這個值比較，設 200 無效）。不要用 `subst` 對應短磁碟機代號：專案放在磁碟機根目錄時 Expo autolinking 找不到 `package.json`，對應到上一層又會和 Gradle 快取裡的原路徑衝突。
- **只編譯手機需要的架構**：`ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android`，快很多。
- **小米手機 adb 安裝**：報 `INSTALL_FAILED_USER_RESTRICTED` 時，是手機上跳出了 USB 安裝確認框，需要在手機上點「繼續安裝」後重試 `adb install -r`。
- **無線 adb 連 Metro**：`adb reverse tcp:8081 tcp:8081`。
- **prebuild 後找不到 SDK**：`npx expo prebuild` 可能重新產生整個 `android/`，連帶刪掉 `android/local.properties`，Gradle 隨即報 `SDK location not found`。設好 `ANDROID_HOME` 環境變數就不再依賴這個檔案。
