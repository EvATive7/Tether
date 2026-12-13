# Tether

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | **한국어** | [Français](README.fr.md) | [Deutsch](README.de.md) | [Español](README.es.md)

휴대폰에서 내 컴퓨터의 agent와 대화합니다. 휴대폰은 [Paseo](https://paseo.sh) 중계를 통해 컴퓨터의 Paseo daemon에 연결되고, 각 대화는 컴퓨터의 agent(Claude Code / Codex / Pi) 하나에 대응합니다. 선택한 작업 공간에서 파일을 읽고 쓰고 명령을 실행합니다.

Claude 모바일 앱을 기준으로 삼습니다. 부드럽고 빠르며 읽기 편한 조판을 지향합니다.

## 현황

**Paseo 연결 단계**: 실제 페어링, 여러 호스트 연결, 디렉터리와 타임라인 동기화, SQLite 캐시, 메시지 전송 / 재전송, 권한 처리, 취소, 첨부 파일 업로드, 모델 구성까지 연결되었습니다. 실제 daemon을 대상으로 한 Android 실기기 / 에뮬레이터 E2E는 아직 남아 있습니다.

앱은 8개 언어를 지원합니다: 영어, 중국어 간체, 중국어 번체, 일본어, 한국어, 스페인어, 프랑스어, 독일어.

## 설계 요점

- 동시에 **컴퓨터 한 대의 작업 공간 하나**에서만 작업합니다. 상단 바나 사이드바 상단에서 전환하고, 컴퓨터는 설정 화면에서 QR 코드를 스캔해 페어링합니다.
- 대화 하나 = agent 하나. 대화를 시작하면 provider가 고정되며, 모델, 사고 강도, 권한 모드만 바꿀 수 있습니다.
- 이 앱이나 Paseo 전면에서 시작한 대화만 표시하고, 하위 agent와 백그라운드 agent는 숨깁니다.
- 첨부: 이미지, 파일(먼저 컴퓨터로 업로드한 뒤 메시지와 함께 전송).
- agent가 작업 중일 때 보낸 메시지는 설정을 따릅니다: 턴이 끝난 뒤 보내도록 대기열에 넣기(기본), 진행 중인 턴 유도, 또는 중단하고 다시 시작. 대기 중인 메시지는 편집하거나 삭제할 수 있습니다.
- 입력창에서 세션의 슬래시 명령을 쓸 수 있고 컨텍스트 사용량을 보여 주며, 모델 시트와 설정 화면에는 provider의 요금제 사용량이 표시됩니다.
- 대화 헤더의 폴더 버튼으로 작업 공간을 읽기 전용으로 탐색합니다. 텍스트, Markdown, 이미지는 앱 안에서 미리 보고, 모든 파일은 공유 시트로 다운로드할 수 있습니다.

## Paseo 접속 시 프로토콜 대응

| 기능 | 프로토콜 (`@getpaseo/protocol`) |
|---|---|
| 페어링 | QR 코드 / `#offer=`의 `ConnectionOfferV2`: `serverId`, `daemonPublicKeyB64`, `relay.endpoint` |
| 메시지 전송 | `send_agent_message` (`images`는 base64, `attachments`에 `uploaded_file` 포함) |
| 파일 업로드 | `file.upload.request` |
| 모델 / 사고 / 모드 변경 | `set_agent_model_request` / `set_agent_thinking_request` / `set_agent_mode_request` |
| 중단 | `cancel_agent_request` |
| 실행 중 추가 전송 | `activeTurnBehavior`: `interrupt` / `steer` / `queue` |
| 보고 있는 대화 | `client_heartbeat` (`deviceType: "mobile"`) |

## 디렉터리

```
src/app/      라우트: 홈(사이드바 + 채팅), 설정, 스캔, 이미지 뷰어
src/i18n/     i18next 초기화, 언어 해석, 언어별 JSON(영어가 원본)
src/shell/    사이드바, 채팅 화면 셸, 컴퓨터와 작업 공간 전환
src/chat/     메시지 목록, 메시지 행, Markdown, 입력창, 첨부와 모델 시트
src/ui/       공용 컴포넌트: 누름 피드백, 바텀 시트, 토스트, 진동
src/store/    zustand 상태
src/paseo/    페어링, 보안 연결 풀, 프로토콜 어댑터, 런타임과 SQLite 캐시
src/theme/    색상, 글자 크기, 모서리 반경, 스프링 파라미터
```

## 개발

준비물: Node.js, Android SDK(`ANDROID_HOME` 설정), USB 디버깅을 켠 휴대폰 또는 에뮬레이터.

```bash
npm install                  # 의존성 설치
npx expo run:android --device --app-id com.evative7.tether.debug   # debug 변형 빌드 및 설치(최초 또는 네이티브 변경 시)
npx expo start --dev-client  # 평소: 설치된 debug 빌드용 Metro 시작
npx tsc --noEmit && npx expo lint && npm test   # 커밋 전
```

`expo run:android`는 debug 변형 "Tether Debug"(패키지명 `com.evative7.tether.debug`)를 설치하며, 정식 버전과 한 휴대폰에 함께 설치할 수 있습니다. `--app-id`를 주면 CLI가 `.debug` 접미사가 붙은 패키지명으로 앱을 실행합니다.

**의존성 추가**: 항상 `npm install <패키지>`가 아니라 `npx expo install <패키지>`를 사용합니다. Expo SDK에 맞는 버전을 골라 줍니다. `npx expo install --check`로 버전 불일치를 확인하고 `--fix`로 고칩니다. 네이티브 코드가 들어 있는 패키지(`expo-dev-client` 자체 포함)를 설치한 뒤에는 `expo run:android`를 한 번 다시 실행해야 합니다.

**평소 개발**: JS만 바꿨다면 네이티브를 다시 빌드할 필요가 없습니다. debug 변형을 한 번 설치한 뒤 `npx expo start --dev-client`를 실행합니다. 터미널에 번들링 진행 상황과 앱 로그가 표시되고, 다음 키를 쓸 수 있습니다.

- `j` React Native DevTools 열기(콘솔, 중단점, 네트워크, React 컴포넌트)
- `r` 앱 다시 불러오기
- `m` 휴대폰에서 개발 메뉴 열기(휴대폰을 흔들어도 됨)
- 명령에 `--clear`를 붙이면 Metro 캐시를 비우고 시작

USB로 연결했다면 `adb reverse tcp:8081 tcp:8081`을 실행해 앱이 컴퓨터의 Metro에 접속할 수 있게 합니다(휴대폰을 다시 연결하면 다시 실행).

`expo run:android`는 네이티브 의존성이나 config plugin(`app.json`)이 바뀔 때만 다시 실행합니다. release 빌드는 R8, 리소스 축소, PNG crunch 때문에 원래 느리므로 개발 중에는 debug 변형을 씁니다.

**8081 포트 사용 중**: Metro가 `Port 8081 is being used by another process`라고 하면 예전 Metro가 아직 실행 중입니다. `adb reverse`와 dev client는 8081을 기준으로 하므로 포트를 바꾸지 말고 예전 프로세스를 종료합니다.

```powershell
Get-NetTCPConnection -LocalPort 8081 -State Listen | ForEach-Object { taskkill /PID $_.OwningProcess /T /F }
```

## 배포

주석 태그 `v*`를 푸시하면 배포됩니다: GitHub Actions가 태그에서 버전 번호를 얻고 타입 검사, lint, 테스트를 실행한 뒤 서명된 릴리스 APK(arm64-v8a 전용)를 빌드해 GitHub Release에 첨부합니다. 버전 번호는 직접 적지 않으며, 자세한 내용은 [AGENTS.md](AGENTS.md#version-management)를 참고하세요.

저장소에 설정해야 하는 secrets: `KEYSTORE_BASE64`(릴리스 keystore의 base64), `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.

### 주의할 점

- **Windows의 긴 경로**: gesture-handler의 C++ 중간 파일 경로가 260자를 넘으면 ninja가 `Filename longer than 260 characters`를 보고합니다. `plugins/with-short-object-paths.js`가 각 네이티브 모듈의 C++ 스테이징 디렉터리를 짧고 안정적인 `~/.tcxx/<hash>`로 옮깁니다(`%TEMP%` 밖이므로 저장 공간 센스나 디스크 정리가 지워서 전체 재빌드가 되지 않습니다). 상위 디렉터리는 `TETHER_CXX_DIR`로 바꿀 수 있습니다. `-DCMAKE_OBJECT_PATH_MAX`는 효과가 없어(CMake는 128 미만 값을 무시합니다) 더 이상 전달하지 않습니다. `subst`로 짧은 드라이브 문자를 매핑하지 마세요. 프로젝트가 드라이브 루트에 있으면 Expo autolinking이 `package.json`을 찾지 못하고, 상위 폴더에 매핑하면 Gradle 캐시의 원래 경로와 충돌합니다.오브젝트 경로에는 프로젝트 경로도 포함되므로 체크아웃을 너무 깊은 곳에 두지 마세요. 워크트리 경로가 깊으면 여전히 한도에 닿을 수 있습니다.
- **Windows에서 빌드가 느림**: Microsoft Defender가 Gradle, CMake, Metro가 쓰는 모든 파일을 검사합니다. 빌드 디렉터리를 제외하는 것이 가장 효과적입니다. 관리자 PowerShell에서 한 번 실행하세요:

  ```powershell
  Add-MpPreference -ExclusionPath (Get-Location)
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.gradle"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.tcxx"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.paseo\worktrees"
  Add-MpPreference -ExclusionPath (Join-Path (Get-Location) '.metro-cache')
  ```

  `plugins/with-gradle-performance.js`가 Gradle 메모리, 빌드 캐시, UTF-8 출력을 설정하고 `metro.config.js`가 Metro 캐시를 `%TEMP%`에서 프로젝트의 `.metro-cache`로 옮깁니다. release 빌드는 매번 JS를 다시 번들합니다(React Native의 Gradle 번들 작업이 `--reset-cache`를 전달하므로 여기서는 약 100초). 캐시가 데워져 있으면 `expo start`와 `expo export`는 몇 초면 끝납니다.또한 `npx expo prebuild`는 `android/app/build`를 삭제하므로 prebuild할 때마다 다시 빌드해야 합니다. Gradle 빌드 캐시 덕분에 7분이 아니라 약 3분이면 됩니다.
- **Expo 사전 빌드 네이티브 라이브러리**: `[expo-modules-core] Ignoring prebuilt libs: built for RN 0.88.1, installed RN 0.88.2 - building from source`는 사용 중인 React Native 패치 버전용 사전 빌드가 아직 없어 expo-modules-core를 소스에서 빌드한다는 뜻입니다. `react-native`를 다운그레이드하지 말고, 업그레이드 후 `npx expo install --check`로 다시 확인하세요.
- **javac / Gradle 출력 깨짐**: GBK 콘솔에서는 컴파일러 메시지가 깨져 보일 수 있습니다. `plugins/with-gradle-performance.js`가 이미 Gradle JVM에 `-Dfile.encoding=UTF-8`을 전달합니다. 그래도 깨지면 `chcp 65001` 콘솔에서 빌드하거나 `JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8`을 설정하세요.
- **휴대폰에 필요한 ABI만 빌드**: `ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android`를 쓰면 훨씬 빠릅니다.
- **Xiaomi 휴대폰 adb 설치**: `INSTALL_FAILED_USER_RESTRICTED`가 나오면 휴대폰에 USB 설치 확인 대화상자가 떠 있는 것입니다. 휴대폰에서 "계속 설치"를 누른 뒤 `adb install -r`을 다시 실행하세요.
- **무선 adb로 Metro 연결**: `adb reverse tcp:8081 tcp:8081`.
- **prebuild 후 SDK를 찾지 못함**: `npx expo prebuild`가 `android/` 전체를 다시 생성하면서 `android/local.properties`까지 삭제할 수 있고, 그러면 Gradle이 `SDK location not found`를 보고합니다. `ANDROID_HOME` 환경 변수를 설정하면 이 파일에 의존하지 않아도 됩니다.
