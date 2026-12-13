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
- agent 工作時傳送訊息依設定處理：排入佇列待本輪結束後送出（預設）、引導進行中的一輪，或中斷後重新開始；佇列中的訊息可以編輯或刪除。
- 輸入框提供工作階段的斜線指令並顯示上下文用量；模型面板與設定頁顯示 provider 的方案用量。
- 對話頂列的資料夾按鈕可唯讀瀏覽工作區；文字、Markdown 與圖片可在 App 內預覽，任何檔案都能透過系統分享面板下載。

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

準備：Node.js、Android SDK（設定好 `ANDROID_HOME`），以及開啟了 USB 偵錯的手機或模擬器。

```bash
npm install                  # 安裝相依套件
npx expo run:android --device --app-id com.evative7.tether.debug   # 編譯並安裝 debug 變體（首次或原生變更後）
npx expo start --dev-client  # 日常：為已安裝的 debug 包啟動 Metro
npx tsc --noEmit && npx expo lint && npm test   # 提交前
```

`expo run:android` 安裝的是 debug 變體「Tether Debug」（套件名稱 `com.evative7.tether.debug`），可以和正式版同時裝在一支手機上。`--app-id` 讓 CLI 以帶 `.debug` 後綴的套件名稱啟動它。

**新增相依套件**：一律用 `npx expo install <套件>`，不要用 `npm install <套件>`，它會選擇與 Expo SDK 相符的版本。`npx expo install --check` 檢查版本不相符，`--fix` 自動修復。含原生程式碼的套件（包括 `expo-dev-client` 本身）裝完要重新執行一次 `expo run:android`。

**日常迭代**：只改 JS 不需要重新編譯原生。安裝一次 debug 變體後，執行 `npx expo start --dev-client`。終端機會顯示打包進度和 App 日誌，並支援以下按鍵：

- `j` 開啟 React Native DevTools（主控台、中斷點、網路、React 元件樹）
- `r` 重新載入 App
- `m` 在手機上開啟開發選單（搖手機也可以）
- 命令列加上 `--clear` 可清空 Metro 快取後啟動

手機以 USB 連接時，先執行 `adb reverse tcp:8081 tcp:8081`，讓 App 能連到電腦上的 Metro（重新插拔手機後要再執行一次）。

只有原生相依套件或 config plugin（`app.json`）變更時才需要重新執行 `expo run:android`。release 建置本身就慢（R8、資源壓縮和 PNG crunch），迭代時用 debug 變體。

**8081 連接埠被占用**：Metro 提示 `Port 8081 is being used by another process` 時，表示還有舊的 Metro 在執行。不要換連接埠（`adb reverse` 和 dev client 都認 8081），把舊程序結束掉：

```powershell
Get-NetTCPConnection -LocalPort 8081 -State Listen | ForEach-Object { taskkill /PID $_.OwningProcess /T /F }
```

## 發佈

推送附註 tag `v*` 即發佈：GitHub Actions 從 tag 推出版本號，執行型別檢查、lint 與測試，打出簽章的 release APK（僅 arm64-v8a）並附加到 GitHub Release。版本號不手寫，細節見 [AGENTS.md](AGENTS.md#version-management)。

倉庫需要設定的 secrets：`KEYSTORE_BASE64`（release keystore 的 base64）、`KEYSTORE_PASSWORD`、`KEY_ALIAS`、`KEY_PASSWORD`。

### 坑

- **Windows 長路徑**：gesture-handler 的 C++ 中間檔路徑超過 260 字元，ninja 會報 `Filename longer than 260 characters`。`plugins/with-short-object-paths.js` 把每個原生模組的 C++ 中間目錄移到又短又穩定的 `~/.tcxx/<hash>`，不在 `%TEMP%` 裡，儲存體感知 / 磁碟清理不會把它刪掉而導致全量重編。設定 `TETHER_CXX_DIR` 可以把這個父目錄放到別處。`-DCMAKE_OBJECT_PATH_MAX` 沒有用（CMake 會忽略小於 128 的值），建置已經不再傳它；也不要用 `subst` 對應短磁碟機代號：專案放在磁碟機根目錄時 Expo autolinking 找不到 `package.json`，對應到上一層又會和 Gradle 快取裡的原路徑衝突。物件路徑裡仍然包含專案路徑，所以 checkout 目錄別放太深——工作區路徑很深時還是可能碰到上限。
- **Windows 上建置慢**：Microsoft Defender 會掃描 Gradle、CMake、Metro 寫出的每個檔案。排除建置目錄是效益最大的一步——在系統管理員 PowerShell 裡執行一次：

  ```powershell
  Add-MpPreference -ExclusionPath (Get-Location)
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.gradle"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.tcxx"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.paseo\worktrees"
  Add-MpPreference -ExclusionPath (Join-Path (Get-Location) '.metro-cache')
  ```

  `plugins/with-gradle-performance.js` 給 Gradle 加了記憶體、建置快取與 UTF-8 輸出，`metro.config.js` 把 Metro 快取從 `%TEMP%` 移到專案的 `.metro-cache`。release 建置每次仍會重新打包 JS：React Native 的 Gradle bundling 工作固定傳 `--reset-cache`（本機約 100 秒），而快取熱的時候 `expo start` / `expo export` 只要幾秒。另外 `npx expo prebuild` 會刪掉 `android/app/build`，所以每次 prebuild 都要重新建置——有了 Gradle 建置快取，這個過程約三分鐘而不是七分鐘。
- **Expo 預編譯原生函式庫**：日誌裡的 `[expo-modules-core] Ignoring prebuilt libs: built for RN 0.88.1, installed RN 0.88.2 - building from source` 表示 Expo 還沒為目前的 React Native 修補版本提供預編譯產物，expo-modules-core 會從原始碼編譯。不要降級 `react-native`，升級後用 `npx expo install --check` 複查。
- **javac / Gradle 輸出亂碼**：GBK 主控台下編譯訊息可能顯示為亂碼。`plugins/with-gradle-performance.js` 已經給 Gradle JVM 傳了 `-Dfile.encoding=UTF-8`；仍有亂碼時在 `chcp 65001` 的主控台裡建置，或設定 `JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8`。
- **只編譯手機需要的架構**：`ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android`，快很多。
- **小米手機 adb 安裝**：報 `INSTALL_FAILED_USER_RESTRICTED` 時，是手機上跳出了 USB 安裝確認框，需要在手機上點「繼續安裝」後重試 `adb install -r`。
- **無線 adb 連 Metro**：`adb reverse tcp:8081 tcp:8081`。
- **prebuild 後找不到 SDK**：`npx expo prebuild` 可能重新產生整個 `android/`，連帶刪掉 `android/local.properties`，Gradle 隨即報 `SDK location not found`。設好 `ANDROID_HOME` 環境變數就不再依賴這個檔案。
