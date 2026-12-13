<div align="center">

<img src="assets/brand/tether-knot.svg" width="104" alt="Tether logo">

# Tether

**コーディング agent を、ポケットに。**

自分のコンピューターで動く Claude Code・Codex・Pi と、スマホから話せます。

[![Release](https://img.shields.io/github/v/release/EvATive7/Tether?style=flat-square&color=2F7A68)](https://github.com/EvATive7/Tether/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/EvATive7/Tether/release.yml?style=flat-square&label=build)](https://github.com/EvATive7/Tether/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Android-2F7A68?style=flat-square)](https://github.com/EvATive7/Tether/releases/latest)
[![License](https://img.shields.io/github/license/EvATive7/Tether?style=flat-square&color=555)](LICENSE)

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · **日本語** · [한국어](README.ko.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md)

<br>

<img src="docs/screenshots/showcase.png" alt="Tether：会話、モデルシート、ファイルブラウザ、ダークモード">

</div>

<br>

## Tether とは

agent はもともとあなたのコンピューターで、コードやツール、認証情報のすぐそばで動いています。Tether はそれをどこにも移しません。スマホから静かで速い窓を開くだけです。電車でタスクを始め、ソファでコマンドを承認し、コーヒーを飲みながら結果を読む。

Tether は [Paseo](https://paseo.sh) の上に作られています。コンピューター上の Paseo daemon が agent を動かし、スマホは Paseo のエンドツーエンド暗号化されたリレーを通じて接続します。ポート開放も VPN も不要で、コードがクラウドにコピーされることもありません。

目指すのは最高のチャットアプリと同じ体験。なめらかで、速く、読みやすく。

## 機能

<table>
<tr>
<td width="50%" valign="top">

### 💬 ターミナルではなく、会話
Markdown、表、コードブロックをきちんと表示。ツール呼び出しと思考は 1 行にまとまり、必要なときだけ展開できます。返信はまるごとコピーも、一部だけ選択もできます。

### 🧠 モデル、思考、権限
会話の途中でもモデル、思考レベル、権限モードを切り替えられ、次のメッセージから反映されます。ツールの使用は会話の中で承認・拒否できます。

### 📎 添付
写真、カメラで撮った画像、ファイルを送れます。ファイルは先にコンピューターへアップロードされ、agent は普通のファイルとして読めます。

</td>
<td width="50%" valign="top">

### ⏩ 作業中でも話しかけられる
実行中に送ったメッセージの扱いを選べます。ターンの後に送る**キュー**、実行中のターンに加える**割り込み**、止めてやり直す**中断**。キュー中のメッセージは編集・削除できます。

### 📂 ワークスペースを閲覧
ワークスペースのファイルを読み取り専用で閲覧。テキスト、Markdown、画像はアプリ内でプレビューでき、どのファイルもスマホにダウンロードできます。

### 📊 プランの使用量がひと目で
provider ごとの上限とリセット時刻を、専用画面とモデルシートの上部で確認できます。使用済み・残りのどちらでも表示できます。

</td>
</tr>
</table>

**ほかにも：** 複数のコンピューターとワークスペース · agent セッションのスラッシュコマンド · 会話の検索とアーカイブ · ライト／ダークテーマ · 触覚フィードバック · 8 言語（English、简体中文、繁體中文、日本語、한국어、Français、Deutsch、Español）。

## スクリーンショット

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/screenshots/chat-light.png" width="250" alt="会話"><br><sub>読みやすい返信、たたまれたツール呼び出し</sub></td>
<td align="center"><img src="docs/screenshots/model-sheet.png" width="250" alt="モデルシート"><br><sub>モデル、思考、プランの使用量</sub></td>
<td align="center"><img src="docs/screenshots/files.png" width="250" alt="ファイルブラウザ"><br><sub>ワークスペースを閲覧</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/chat-dark.png" width="250" alt="ダークモード"><br><sub>ダークモード</sub></td>
<td align="center" colspan="2"><img src="docs/screenshots/plan-usage.png" width="340" alt="プランの使用量"><br><sub>プランの使用量を使用済み・残りで表示</sub></td>
</tr>
</table>
</div>

<sub>スクリーンショットは英語表示です。</sub>

## はじめかた

1. **コンピューターに** [Paseo](https://paseo.sh) をインストールし、少なくとも 1 つの agent CLI（[Claude Code](https://docs.anthropic.com/en/docs/claude-code)、[Codex](https://github.com/openai/codex)、Pi）が使えることを確認します。
2. **スマホで** [Releases](https://github.com/EvATive7/Tether/releases/latest) から最新の `app-release.apk` をダウンロードしてインストールします。
3. **ペアリングします。** Tether で **設定 → QR コードでコンピューターを追加** を開いて Paseo のペアリングコードを読み取るか、コンピューターで `paseo daemon pair` を実行して **ペアリングリンクを入力** を使います。
4. ワークスペースを選んで、あいさつしましょう。👋

> [!NOTE]
> Tether は今のところ Android 専用です。ペアリングの鍵はスマホの安全なストレージに保存され、スマホとコンピューター間の通信はすべて Paseo リレーでエンドツーエンド暗号化されます。

## しくみ

```mermaid
flowchart LR
    phone["📱 Tether<br/><sub>あなたのスマホ</sub>"]
    relay["🔒 Paseo リレー<br/><sub>エンドツーエンド暗号化</sub>"]
    daemon["🖥️ Paseo daemon<br/><sub>あなたのコンピューター</sub>"]
    agents["Claude Code · Codex · Pi<br/><sub>あなたのワークスペースで</sub>"]
    phone <--> relay <--> daemon --> agents
```

- **1 つの会話 = コンピューター上の 1 つの agent** で、選んだワークスペースで作業します。会話が始まると provider は固定されますが、モデル、思考レベル、権限モードは変更できます。
- **一度に作業するのは 1 台のコンピューターの 1 つのワークスペース。** 上部バーか会話一覧の上部から切り替えます。
- **一覧に出るのは自分で始めた会話だけ**（Tether または Paseo アプリから）。サブ agent やバックグラウンドの agent は表示されません。

## よくある質問

<details>
<summary><b>コードがコンピューターの外に出ることは？</b></summary>

agent が自分の provider に送る内容だけで、デスクで使うときとまったく同じです。リレーはスマホと daemon の間で暗号化された通信を中継するだけで、Tether 自体のサーバーはありません。
</details>

<details>
<summary><b>複数のコンピューターをつなげますか？</b></summary>

はい。**設定 → コンピューター** で何台でも追加でき、名前を付けたり、それぞれに既定のワークスペースを設定したりできます。
</details>

<details>
<summary><b>agent の作業中にアプリを閉じたら？</b></summary>

何も起きません。agent はコンピューター上で動き続けます。Tether をもう一度開けば、会話が追いつきます。
</details>

<details>
<summary><b>iOS 版はありますか？</b></summary>

まだありません。Expo と React Native で作られているので iOS 版も技術的には可能ですが、現在リリースしているのは Android 版だけです。
</details>

## 開発

Tether は TypeScript で書かれた Expo / React Native アプリです。ビルドと実行、プロトコルの対応、リリース手順、既知の落とし穴は **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**（英語）にまとめています。

```bash
npm install
npx expo run:android --device --app-id com.evative7.tether.debug   # 初回 / ネイティブ変更後
npx expo start --dev-client                                         # 普段の開発
npx tsc --noEmit && npx expo lint && npm test                       # コミット前
```

## ライセンス

[MIT](LICENSE)
