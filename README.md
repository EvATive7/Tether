# Tether

**English** | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Español](README.es.md)

Talk to the agents on your own computer from your phone. The phone reaches the Paseo daemon on your computer through the [Paseo](https://paseo.sh) relay; every conversation is one agent on that computer (Claude Code / Codex / Pi) reading and writing files and running commands in the selected workspace.

The experience takes the Claude mobile app as its benchmark: fluid, fast, comfortable typography.

## Status

**Paseo integration stage**: real pairing, multi-host connections, workspace and timeline sync, SQLite caching, sending and retrying messages, permission handling, cancel, attachment upload and model configuration are in place. End-to-end testing against a real daemon on an Android device or emulator is still pending.

The app is available in 8 languages: English, Simplified Chinese, Traditional Chinese, Japanese, Korean, Spanish, French and German.

## Design highlights

- Work in **one workspace on one computer** at a time; switch from the top bar or the top of the sidebar. Computers are paired from the settings screen by scanning a QR code.
- One conversation = one agent. The provider is locked once a conversation starts; only the model, thinking level and permission mode can change.
- Only conversations started from this app or from the Paseo app are listed; sub-agents and background agents stay hidden.
- Attachments: images and files (uploaded to the computer first, then sent along with the message).

## Protocol mapping

| Feature | Protocol (`@getpaseo/protocol`) |
|---|---|
| Pairing | QR code / `ConnectionOfferV2` in `#offer=` : `serverId`, `daemonPublicKeyB64`, `relay.endpoint` |
| Sending a message | `send_agent_message` (`images` are base64, `attachments` contain `uploaded_file`) |
| Uploading a file | `file.upload.request` |
| Model / thinking / mode | `set_agent_model_request` / `set_agent_thinking_request` / `set_agent_mode_request` |
| Interrupt | `cancel_agent_request` |
| Sending while running | `activeTurnBehavior`: `interrupt` / `steer` / `queue` |
| Which conversation is open | `client_heartbeat` (`deviceType: "mobile"`) |

## Layout

```
src/app/      routes: home (drawer + chat), settings, scan, image viewer
src/i18n/     i18next setup, language resolution, locale JSON (en is the source)
src/shell/    drawer, chat screen shell, computer and workspace switching
src/chat/     message list, message rows, Markdown, composer, attachment and model sheets
src/ui/       shared components: press feedback, bottom sheet, toast, haptics
src/store/    zustand state
src/paseo/    pairing, secure connection pool, protocol adapters, runtime and SQLite cache
src/theme/    colors, type scale, radii, spring parameters
```

## Development

```bash
npm install
npx expo run:android      # first run, or after changing native dependencies
npx expo start --dev-client
npx tsc --noEmit && npx expo lint
```

`expo run:android` installs the debug variant "Tether Debug" (`com.evative7.tether.debug`), which can live next to the release build on the same phone.

## Releasing

Pushing an annotated `v*` tag publishes a release: GitHub Actions derives the version number from the tag, runs the type checker, lint and tests, builds a signed release APK (arm64-v8a only) and attaches it to the GitHub Release. The version number is never written by hand; see [AGENTS.md](AGENTS.md#version-management) for details.

Required repository secrets: `KEYSTORE_BASE64` (base64 of the release keystore), `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.

### Pitfalls

- **Long paths on Windows**: gesture-handler's C++ intermediate file paths exceed 260 characters and ninja reports `Filename longer than 260 characters`. `plugins/with-short-object-paths.js` passes `-DCMAKE_OBJECT_PATH_MAX=80` to CMake so overlength intermediate file names switch to hashed short names (Ninja compares only the intermediate file name itself against this value; 200 does not work). Do not map a short drive letter with `subst`: when the project sits at the drive root, Expo autolinking cannot find `package.json`, and mapping to the parent collides with the original paths in the Gradle cache.
- **Only build the ABI the phone needs**: `ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android` is much faster.
- **Installing via adb on Xiaomi phones**: when `INSTALL_FAILED_USER_RESTRICTED` is reported, the phone is showing a USB install confirmation dialog — tap "Continue install" on the phone and retry `adb install -r`.
- **Wireless adb with Metro**: `adb reverse tcp:8081 tcp:8081`.
- **SDK not found after prebuild**: `npx expo prebuild` can regenerate the whole `android/` directory and delete `android/local.properties` along with it, after which Gradle reports `SDK location not found`. Set the `ANDROID_HOME` environment variable and this file is no longer needed.
