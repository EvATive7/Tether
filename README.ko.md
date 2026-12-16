<div align="center">

<img src="assets/brand/tether-knot.svg" width="104" alt="Tether logo">

# Tether

**정말 쓰기 편한 Paseo 모바일 앱.**

컴퓨터의 코딩 agent와 휴대폰으로 대화하세요. Paseo가 실행하는 agent라면 무엇이든.

[![Release](https://img.shields.io/github/v/release/EvATive7/Tether?style=flat-square&color=2F7A68)](https://github.com/EvATive7/Tether/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/EvATive7/Tether/release.yml?style=flat-square&label=build)](https://github.com/EvATive7/Tether/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Android-2F7A68?style=flat-square)](https://github.com/EvATive7/Tether/releases/latest)
[![License](https://img.shields.io/github/license/EvATive7/Tether?style=flat-square&color=555)](LICENSE)

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · **한국어** · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md)

<br>

<img src="docs/screenshots/showcase.png" alt="Tether: 대화, 모델 시트, 파일 탐색기, 다크 모드">

</div>

<br>

## Tether란?

[Paseo](https://paseo.sh)는 Claude Code, Codex, Gemini, Pi를 비롯해 지원하는 모든 provider의 코딩 agent를 내 컴퓨터에서 실행하고, 어디서든 접속할 수 있게 해 줍니다. agent 실행, 워크스페이스 관리, 종단 간 암호화 릴레이를 통한 휴대폰 연결 같은 어려운 부분은 Paseo가 잘 해냅니다.

하지만 기본 모바일 앱은 휴대폰에서 쓰기 어렵습니다. **Tether는 같은 Paseo를 위한 또 다른 프런트엔드입니다.** 컴퓨터 쪽은 그대로 두고, 휴대폰에는 휴대폰만을 위해 설계한 앱을 씁니다. 부드러운 스크롤, 편안한 글꼴과 배치, 시트와 제스처, 그리고 대화처럼 읽히는 채팅.

컴퓨터에는 Paseo 말고 설치할 것이 없습니다. Tether는 기존 daemon과 페어링해 같은 agent를 봅니다.

## 기능

<table>
<tr>
<td width="50%" valign="top">

### 💬 터미널이 아닌 대화
Markdown, 표, 코드 블록이 제대로 렌더링됩니다. 도구 호출과 생각 과정은 한 줄로 접혀 있다가 필요할 때 펼칠 수 있습니다. 답장을 통째로 복사하거나 원하는 부분만 선택하세요.

### 🧠 모델, 생각, 권한
대화 중에도 모델, 생각 수준, 권한 모드를 바꿀 수 있으며 다음 메시지부터 적용됩니다. 도구 사용은 대화 안에서 바로 승인하거나 거부합니다.

### 📎 첨부
사진, 카메라로 찍은 이미지, 파일을 보낼 수 있습니다. 파일은 먼저 컴퓨터에 업로드되므로 agent가 일반 파일처럼 읽을 수 있습니다.

</td>
<td width="50%" valign="top">

### ⏩ 작업 중에도 말을 걸 수 있게
실행 중에 보낸 메시지를 어떻게 처리할지 고르세요. 턴이 끝난 뒤 보내는 **대기열**, 진행 중인 턴에 넣는 **끼어들기**, 멈추고 다시 시작하는 **중단**. 대기 중인 메시지는 수정하거나 삭제할 수 있습니다.

### 📂 워크스페이스 탐색
워크스페이스의 파일을 읽기 전용으로 둘러보세요. 텍스트, Markdown, 이미지는 앱 안에서 미리 보고, 어떤 파일이든 휴대폰으로 내려받을 수 있습니다.

### 📊 플랜 사용량을 한눈에
provider별 한도와 초기화 시간을 전용 화면과 모델 시트 상단에서 확인하세요. 사용한 양이나 남은 양으로 표시할 수 있습니다.

</td>
</tr>
</table>

**그 밖에:** 하위 agent 패널에서 위임한 작업 확인 · 로컬 파일 및 이미지 링크를 눌러 미리 보고 원격 이미지도 대화에 표시 · Android에서 2초 안에 뒤로 버튼을 한 번 더 누르면 종료 · 여러 컴퓨터와 워크스페이스 · agent 세션의 슬래시 명령 · 대화 검색과 보관 · 라이트·다크 테마 · 햅틱 · 8개 언어 (English, 简体中文, 繁體中文, 日本語, 한국어, Français, Deutsch, Español).

## 스크린샷

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/screenshots/chat-light.png" width="250" alt="대화"><br><sub>읽기 쉬운 답장, 접힌 도구 호출</sub></td>
<td align="center"><img src="docs/screenshots/model-sheet.png" width="250" alt="모델 시트"><br><sub>모델, 생각 수준, 플랜 사용량</sub></td>
<td align="center"><img src="docs/screenshots/files.png" width="250" alt="파일 탐색기"><br><sub>워크스페이스 탐색</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/chat-dark.png" width="250" alt="다크 모드"><br><sub>다크 모드</sub></td>
<td align="center" colspan="2"><img src="docs/screenshots/plan-usage.png" width="340" alt="플랜 사용량"><br><sub>사용한 양 또는 남은 양으로 보는 플랜 사용량</sub></td>
</tr>
</table>
</div>

<sub>스크린샷은 영어 화면입니다.</sub>

## 시작하기

1. **컴퓨터에** [Paseo](https://paseo.sh)를 설치하고, 지원되는 agent provider를 하나 설정하세요.
2. **휴대폰에서** [Releases](https://github.com/EvATive7/Tether/releases/latest)의 최신 `app-release.apk`를 내려받아 설치하세요.
3. **페어링하세요.** Tether에서 **설정 → QR 코드로 컴퓨터 추가**를 열고 Paseo의 페어링 코드를 스캔하거나, 컴퓨터에서 `paseo daemon pair`를 실행한 뒤 **페어링 링크 입력**을 사용하세요.
4. 워크스페이스를 고르고 인사해 보세요. 👋

> [!NOTE]
> Tether는 현재 Android 전용입니다. 페어링 키는 휴대폰의 보안 저장소에 보관되며, 휴대폰과 컴퓨터 사이의 모든 통신은 Paseo 릴레이를 통해 종단 간 암호화됩니다.

## 작동 방식

```mermaid
flowchart LR
    phone["📱 Tether<br/><sub>내 휴대폰</sub>"]
    relay["🔒 Paseo 릴레이<br/><sub>종단 간 암호화</sub>"]
    daemon["🖥️ Paseo daemon<br/><sub>내 컴퓨터</sub>"]
    agents["모든 Paseo agent<br/><sub>Claude Code · Codex · Gemini · Pi · …</sub>"]
    phone <--> relay <--> daemon --> agents
```

- **대화 하나 = 컴퓨터의 agent 하나**이며, 선택한 워크스페이스에서 일합니다. 대화가 시작되면 provider는 고정되지만 모델, 생각 수준, 권한 모드는 바꿀 수 있습니다.
- **한 번에 한 컴퓨터의 한 워크스페이스에서 작업합니다.** 상단 바나 대화 목록 위쪽에서 전환하세요.
- **직접 시작한 대화만** 목록에 나옵니다 (Tether 또는 Paseo 앱에서). 하위 agent와 백그라운드 agent는 방해하지 않습니다.

## 자주 묻는 질문

<details>
<summary><b>Tether는 Paseo 공식 앱인가요?</b></summary>

아닙니다. Tether는 Paseo의 공개 프로토콜로 통신하는 독립 클라이언트입니다. agent는 Paseo가 실행하고, Tether는 그것을 휴대폰에서 편하게 쓰게 해 줄 뿐입니다. Paseo 자체 앱과 함께 써도 됩니다.
</details>

<details>
<summary><b>어떤 agent와 함께 쓸 수 있나요?</b></summary>

Paseo daemon이 실행하는 것이라면 무엇이든. provider, 모델, 생각 수준, 권한 모드는 daemon이 알려 주는 그대로 보여 주므로, Paseo에 새 provider가 추가되면 앱을 업데이트하지 않아도 Tether에 나타납니다.
</details>

<details>
<summary><b>내 코드가 컴퓨터 밖으로 나가나요?</b></summary>

agent가 자기 provider에게 보내는 내용뿐이며, 책상 앞에서 쓸 때와 똑같습니다. 릴레이는 휴대폰과 daemon 사이의 암호화된 트래픽만 전달하고, Tether에는 자체 서버가 없습니다.
</details>

<details>
<summary><b>컴퓨터를 여러 대 연결할 수 있나요?</b></summary>

네. **설정 → 컴퓨터**에서 원하는 만큼 추가하고, 이름을 붙이고, 각각 기본 워크스페이스를 정할 수 있습니다.
</details>

<details>
<summary><b>agent가 작업 중일 때 앱을 닫으면요?</b></summary>

아무 일도 없습니다. agent는 컴퓨터에서 계속 실행됩니다. Tether를 다시 열면 대화가 따라잡습니다.
</details>

<details>
<summary><b>iOS 버전이 있나요?</b></summary>

아직 없습니다. Expo와 React Native로 만들어져 iOS 빌드도 가능하지만, 현재는 Android 버전만 배포합니다.
</details>

## 개발

Tether는 TypeScript로 작성된 Expo / React Native 앱입니다. 빌드와 실행, 프로토콜 매핑, 릴리스 절차, 알려진 함정은 **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**(영어)에 정리되어 있습니다.

```bash
npm install
npx expo run:android --device --app-id com.evative7.tether.debug   # 첫 실행 / 네이티브 변경 후
npx expo start --dev-client                                         # 일상 개발
npx tsc --noEmit && npx expo lint && npm test                       # 커밋 전
```

## 라이선스

[MIT](LICENSE)
