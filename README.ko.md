<div align="center">

<img src="assets/brand/tether-knot.svg" width="104" alt="Tether logo">

# Tether

**코딩 agent를 주머니 속에.**

내 컴퓨터에서 실행 중인 Claude Code, Codex, Pi와 휴대폰으로 대화하세요.

[![Release](https://img.shields.io/github/v/release/EvATive7/Tether?style=flat-square&color=2F7A68)](https://github.com/EvATive7/Tether/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/EvATive7/Tether/release.yml?style=flat-square&label=build)](https://github.com/EvATive7/Tether/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Android-2F7A68?style=flat-square)](https://github.com/EvATive7/Tether/releases/latest)
[![License](https://img.shields.io/github/license/EvATive7/Tether?style=flat-square&color=555)](LICENSE)

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · **한국어** · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md)

<br>

<img src="docs/screenshots/showcase.png" alt="Tether: 대화, 모델 시트, 파일 탐색기, 다크 모드">

</div>

<br>

## 왜 Tether인가

agent는 원래 내 컴퓨터에서, 코드와 도구와 자격 증명 바로 옆에서 실행됩니다. Tether는 그것을 어디로도 옮기지 않습니다. 휴대폰에서 차분하고 빠른 창을 하나 열어 줄 뿐입니다. 지하철에서 작업을 시작하고, 소파에서 명령을 승인하고, 커피를 마시며 결과를 읽으세요.

Tether는 [Paseo](https://paseo.sh) 위에 만들어졌습니다. 컴퓨터의 Paseo daemon이 agent를 실행하고, 휴대폰은 Paseo의 종단 간 암호화 릴레이를 통해 연결됩니다. 포트 포워딩도 VPN도 필요 없고, 코드가 클라우드로 복사되지도 않습니다.

목표는 최고의 채팅 앱 수준의 경험입니다. 부드럽고, 빠르고, 읽기 편하게.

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

**그 밖에:** 여러 컴퓨터와 워크스페이스 · agent 세션의 슬래시 명령 · 대화 검색과 보관 · 라이트·다크 테마 · 햅틱 · 8개 언어 (English, 简体中文, 繁體中文, 日本語, 한국어, Français, Deutsch, Español).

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

1. **컴퓨터에** [Paseo](https://paseo.sh)를 설치하고, agent CLI가 하나 이상 동작하는지 확인하세요: [Claude Code](https://docs.anthropic.com/en/docs/claude-code), [Codex](https://github.com/openai/codex), Pi.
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
    agents["Claude Code · Codex · Pi<br/><sub>내 워크스페이스에서</sub>"]
    phone <--> relay <--> daemon --> agents
```

- **대화 하나 = 컴퓨터의 agent 하나**이며, 선택한 워크스페이스에서 일합니다. 대화가 시작되면 provider는 고정되지만 모델, 생각 수준, 권한 모드는 바꿀 수 있습니다.
- **한 번에 한 컴퓨터의 한 워크스페이스에서 작업합니다.** 상단 바나 대화 목록 위쪽에서 전환하세요.
- **직접 시작한 대화만** 목록에 나옵니다 (Tether 또는 Paseo 앱에서). 하위 agent와 백그라운드 agent는 방해하지 않습니다.

## 자주 묻는 질문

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
