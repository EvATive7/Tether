# Tether

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | **日本語** | [한국어](README.ko.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Español](README.es.md)

スマートフォンから、自分のコンピューター上の agent と会話できます。スマートフォンは [Paseo](https://paseo.sh) のリレー経由でコンピューター上の Paseo daemon に接続し、各会話はコンピューター上の 1 つの agent（Claude Code / Codex / Pi）に対応します。選んだワークスペースでファイルを読み書きし、コマンドを実行します。

Claude のモバイルアプリを体験の基準にしています。滑らかで速く、読みやすい組版です。

## 現状

**Paseo 接続フェーズ**：実際のペアリング、複数ホストへの接続、ディレクトリとタイムラインの同期、SQLite キャッシュ、メッセージの送信 / 再送、権限処理、キャンセル、添付ファイルのアップロード、モデル設定まで接続済みです。実際の daemon に対する Android 実機 / エミュレーターでの E2E は未実施です。

アプリは 8 言語に対応しています：英語、簡体字中国語、繁体字中国語、日本語、韓国語、スペイン語、フランス語、ドイツ語。

## 設計の要点

- 同時に**1 台のコンピューターの 1 つのワークスペース**でのみ作業します。上部バーまたはサイドバー上部から切り替えます。コンピューターは設定画面で QR コードをスキャンしてペアリングします。
- 1 つの会話 = 1 つの agent。会話を開始すると provider は固定され、変更できるのはモデル、思考の強さ、権限モードだけです。
- このアプリまたは Paseo の前面から開始した会話だけを表示し、サブエージェントとバックグラウンドの agent は表示しません。
- 添付：画像、ファイル（先にコンピューターへアップロードし、メッセージと一緒に送信します）。
- agent の作業中に送ったメッセージは設定に従います：ターン終了後に送るキュー（既定）、実行中のターンへの誘導、または中断してやり直し。キュー内のメッセージは編集・削除できます。
- 入力欄ではセッションのスラッシュコマンドを使え、コンテキスト使用量を表示します。モデルシートと設定画面には provider のプラン使用量を表示します。
- 会話ヘッダーのフォルダーボタンからワークスペースを読み取り専用で閲覧できます。テキスト・Markdown・画像はアプリ内でプレビューでき、どのファイルも共有シートからダウンロードできます。

## Paseo 接続時のプロトコル対応

| 機能 | プロトコル（`@getpaseo/protocol`） |
|---|---|
| ペアリング | QR コード / `#offer=` 内の `ConnectionOfferV2`：`serverId`、`daemonPublicKeyB64`、`relay.endpoint` |
| メッセージ送信 | `send_agent_message`（`images` は base64、`attachments` は `uploaded_file` を含む） |
| ファイルのアップロード | `file.upload.request` |
| モデル / 思考 / モードの変更 | `set_agent_model_request` / `set_agent_thinking_request` / `set_agent_mode_request` |
| 中断 | `cancel_agent_request` |
| 実行中の追加送信 | `activeTurnBehavior`: `interrupt` / `steer` / `queue` |
| 表示中の会話 | `client_heartbeat`（`deviceType: "mobile"`） |

## ディレクトリ

```
src/app/      ルート：ホーム（サイドバー + チャット）、設定、スキャン、画像ビューア
src/i18n/     i18next の初期化、言語解決、各言語の JSON（英語が原本）
src/shell/    サイドバー、チャット画面のシェル、コンピューターとワークスペースの切り替え
src/chat/     メッセージ一覧、各メッセージ行、Markdown、入力欄、添付とモデルのシート
src/ui/       共通コンポーネント：押下フィードバック、ボトムシート、トースト、触覚
src/store/    zustand の状態
src/paseo/    ペアリング、安全な接続プール、プロトコル変換、ランタイムと SQLite キャッシュ
src/theme/    色、文字サイズ、角丸、スプリングのパラメーター
```

## 開発

必要なもの：Node.js、Android SDK（`ANDROID_HOME` を設定）、USB デバッグを有効にしたスマートフォンまたはエミュレーター。

```bash
npm install                  # 依存関係をインストール
npx expo run:android --device --app-id com.evative7.tether.debug   # debug 版をビルドしてインストール（初回・ネイティブ変更時）
npx expo start --dev-client  # 普段：インストール済み debug 版向けに Metro を起動
npx tsc --noEmit && npx expo lint && npm test   # コミット前
```

`expo run:android` は debug 版「Tether Debug」（パッケージ名 `com.evative7.tether.debug`）をインストールします。リリース版と同じ端末に共存できます。`--app-id` を付けると、CLI が `.debug` 付きのパッケージ名でアプリを起動できます。

**依存関係の追加**：必ず `npx expo install <パッケージ>` を使い、`npm install <パッケージ>` は使いません。Expo SDK に合うバージョンが選ばれます。`npx expo install --check` でバージョンの不一致を確認し、`--fix` で修正できます。ネイティブコードを含むパッケージ（`expo-dev-client` 自体も含む）を入れたら、`expo run:android` を一度やり直します。

**普段の開発**：JS だけの変更ならネイティブの再ビルドは不要です。debug 版を一度インストールしたら `npx expo start --dev-client` を実行します。ターミナルにはバンドルの進捗とアプリのログが表示され、次のキーが使えます。

- `j` React Native DevTools を開く（コンソール、ブレークポイント、ネットワーク、React コンポーネント）
- `r` アプリを再読み込み
- `m` 端末で開発メニューを開く（端末を振っても開けます）
- コマンドに `--clear` を付けると Metro のキャッシュを空にして起動

USB 接続の場合は `adb reverse tcp:8081 tcp:8081` を実行し、アプリから PC の Metro に届くようにします（端末をつなぎ直したら再実行）。

`expo run:android` をやり直すのは、ネイティブ依存関係や config plugin（`app.json`）を変えたときだけです。リリースビルドは R8、リソース圧縮、PNG crunch のため遅いので、開発中は debug 版を使います。

**ポート 8081 が使用中**：Metro が `Port 8081 is being used by another process` と表示したら、古い Metro が残っています。`adb reverse` と dev client は 8081 を前提にしているので、ポートを変えずに古いプロセスを止めます。

```powershell
Get-NetTCPConnection -LocalPort 8081 -State Listen | ForEach-Object { taskkill /PID $_.OwningProcess /T /F }
```

## リリース

注釈付きタグ `v*` をプッシュするとリリースされます：GitHub Actions がタグからバージョン番号を取得し、型チェック・lint・テストを実行して署名済みのリリース APK（arm64-v8a のみ）をビルドし、GitHub Release に添付します。バージョン番号は手で書きません。詳細は [AGENTS.md](AGENTS.md#version-management) を参照してください。

リポジトリに設定する secrets：`KEYSTORE_BASE64`（リリース用 keystore の base64）、`KEYSTORE_PASSWORD`、`KEY_ALIAS`、`KEY_PASSWORD`。

### 注意点

- **Windows の長いパス**：gesture-handler の C++ 中間ファイルのパスが 260 文字を超えると、ninja が `Filename longer than 260 characters` を報告します。`plugins/with-short-object-paths.js` は各ネイティブモジュールの C++ ステージングディレクトリを短く安定した `~/.tcxx/<hash>` に移します（`%TEMP%` の外なので、ストレージセンスやディスククリーンアップに消されず全量再ビルドになりません）。親ディレクトリは `TETHER_CXX_DIR` で変更できます。`-DCMAKE_OBJECT_PATH_MAX` は効果がありません（CMake は 128 未満の値を無視します）ので、ビルドでは渡さなくなりました。`subst` で短いドライブ文字に割り当てないでください。プロジェクトがドライブ直下にあると Expo autolinking が `package.json` を見つけられず、1 つ上の階層に割り当てると Gradle キャッシュ内の元のパスと衝突します。オブジェクトパスにはプロジェクトのパスも含まれるため、チェックアウトはあまり深い場所に置かないでください。ワークツリーが深いと上限に達することがあります。
- **Windows でビルドが遅い**：Microsoft Defender が Gradle、CMake、Metro の書き込むすべてのファイルを走査します。ビルドディレクトリの除外が最も効果的です。管理者 PowerShell で一度だけ実行してください：

  ```powershell
  Add-MpPreference -ExclusionPath (Get-Location)
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.gradle"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.tcxx"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.paseo\worktrees"
  Add-MpPreference -ExclusionPath (Join-Path (Get-Location) '.metro-cache')
  ```

  `plugins/with-gradle-performance.js` が Gradle のメモリ、ビルドキャッシュ、UTF-8 出力を設定し、`metro.config.js` が Metro キャッシュを `%TEMP%` からプロジェクトの `.metro-cache` に移します。release ビルドは毎回 JS を再バンドルします（React Native の Gradle バンドルタスクが `--reset-cache` を渡すため、ここでは約 100 秒）。キャッシュが温まっていれば `expo start` や `expo export` は数秒で終わります。なお `npx expo prebuild` は `android/app/build` を削除するため、prebuild のたびに再ビルドが必要です。Gradle のビルドキャッシュにより、7 分ではなく約 3 分で済みます。
- **Expo のプリビルド済みネイティブライブラリ**：`[expo-modules-core] Ignoring prebuilt libs: built for RN 0.88.1, installed RN 0.88.2 - building from source` は、使用中の React Native パッチ版向けのプリビルドがまだ無く、expo-modules-core をソースからビルドしているという意味です。`react-native` をダウングレードせず、アップグレード後に `npx expo install --check` で再確認してください。
- **javac / Gradle の出力が文字化けする**：GBK のコンソールではコンパイラのメッセージが文字化けすることがあります。`plugins/with-gradle-performance.js` が Gradle JVM に `-Dfile.encoding=UTF-8` を渡しています。それでも文字化けする場合は `chcp 65001` のコンソールでビルドするか、`JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8` を設定してください。
- **端末に必要な ABI だけをビルド**：`ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android` で大幅に速くなります。
- **Xiaomi 端末への adb インストール**：`INSTALL_FAILED_USER_RESTRICTED` が出るときは、端末に USB インストールの確認ダイアログが出ています。端末で「インストールを続行」を押してから `adb install -r` を再実行してください。
- **ワイヤレス adb で Metro に接続**：`adb reverse tcp:8081 tcp:8081`。
- **prebuild 後に SDK が見つからない**：`npx expo prebuild` が `android/` 全体を再生成し、`android/local.properties` も削除されることがあり、Gradle が `SDK location not found` を報告します。`ANDROID_HOME` 環境変数を設定すればこのファイルに依存しなくなります。
