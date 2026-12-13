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
- Sending while the agent works follows a setting: queue it for after the turn (default), steer the running turn, or interrupt and start over. Queued messages can be edited or deleted.
- The composer offers the session's slash commands. The model sheet shows the selected provider's plan usage, and Settings → Plan usage lists every provider's, as used or remaining percent.
- A folder button in the chat header browses the workspace read-only; text, Markdown and images preview in the app, and any file can be downloaded through the share sheet.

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

Requirements: Node.js, the Android SDK (with `ANDROID_HOME` set) and a phone with USB debugging enabled, or an emulator.

```bash
npm install                  # install dependencies
npx expo run:android --device --app-id com.evative7.tether.debug   # build and install the debug variant (first run / native changes)
npx expo start --dev-client  # daily: start Metro for the installed debug build
npx tsc --noEmit && npx expo lint && npm test   # before committing
```

`expo run:android` installs the debug variant "Tether Debug" (`com.evative7.tether.debug`), which can live next to the release build on the same phone. `--app-id` lets the CLI launch it under its `.debug` package name.

**Standalone test build**: the staging variant "Tether Staging" (`com.evative7.tether.staging`) is a normal release build — JS embedded, no Metro needed — under its own package name, so it installs next to both the official release and the debug build. Build it with `cd android && ./gradlew assembleStaging`; the APK lands in `android/app/build/outputs/apk/staging/`.

**Adding dependencies**: always use `npx expo install <package>`, never `npm install <package>` — it picks the version that matches the Expo SDK. `npx expo install --check` finds mismatched versions and `--fix` repairs them. A package with native code (including `expo-dev-client` itself) needs one `expo run:android` afterwards.

**Daily loop**: JS-only changes need no native rebuild. Install the debug variant once, then run `npx expo start --dev-client`. The terminal shows bundling progress and the app's logs, and accepts these keys:

- `j` opens React Native DevTools (console, breakpoints, network, React components)
- `r` reloads the app
- `m` opens the dev menu on the phone (shaking the phone works too)
- `--clear` on the command line starts with an empty Metro cache

With the phone on USB, run `adb reverse tcp:8081 tcp:8081` so the app can reach Metro on the computer (repeat after reconnecting the phone).

Re-run `expo run:android` only when native dependencies or config plugins (`app.json`) change. Release builds are slower by design — R8, resource shrinking and PNG crunching — so use the debug variant while iterating.

**Port 8081 in use**: when Metro reports `Port 8081 is being used by another process`, an old Metro is still running. Stop it instead of switching ports, because `adb reverse` and the dev client expect 8081:

```powershell
Get-NetTCPConnection -LocalPort 8081 -State Listen | ForEach-Object { taskkill /PID $_.OwningProcess /T /F }
```

## Releasing

Pushing an annotated `v*` tag publishes a release: GitHub Actions derives the version number from the tag, runs the type checker, lint and tests, builds a signed release APK (arm64-v8a only) and attaches it to the GitHub Release. The version number is never written by hand; see [AGENTS.md](AGENTS.md#version-management) for details.

Required repository secrets: `KEYSTORE_BASE64` (base64 of the release keystore), `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.

### Pitfalls

- **Long paths on Windows**: gesture-handler's C++ intermediate paths exceed 260 characters and ninja reports `Filename longer than 260 characters`. `plugins/with-short-object-paths.js` moves every native module's C++ staging directory to a short, stable `~/.tcxx/<hash>` — outside `%TEMP%`, so Storage Sense and Disk Cleanup cannot purge it and force a full native rebuild. Set `TETHER_CXX_DIR` to put that parent directory elsewhere. `-DCMAKE_OBJECT_PATH_MAX` does not help (CMake ignores values below 128), so the build no longer passes it; do not map a short drive letter with `subst` either — with the project at the drive root, Expo autolinking cannot find `package.json`, and mapping to the parent collides with the original paths in the Gradle cache. The object paths still contain the project path, so keep the checkout reasonably short — with a deep worktree path the limit can still be hit.
- **Slow builds on Windows**: Microsoft Defender scans every file Gradle, CMake and Metro write. Excluding the build directories is the single biggest win — run this once in an elevated PowerShell:

  ```powershell
  Add-MpPreference -ExclusionPath (Get-Location)
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.gradle"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.tcxx"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.paseo\worktrees"
  Add-MpPreference -ExclusionPath (Join-Path (Get-Location) '.metro-cache')
  ```

  `plugins/with-gradle-performance.js` gives Gradle more memory, the build cache and UTF-8 output, and `metro.config.js` keeps the Metro cache in `<project>/.metro-cache` instead of `%TEMP%`. Release builds still regenerate the final JavaScript bundle and Hermes bytecode when source files change — that is required for correctness — but the config plugin now removes React Native's unnecessary `--reset-cache`, so unchanged Metro transforms are reused. To force a cold Metro rebuild, set `TETHER_RESET_METRO_CACHE=1` for that build. Note that `npx expo prebuild` deletes `android/app/build`, so every prebuild costs a rebuild; the Gradle build cache keeps that cost lower.

  The app also uses Paseo's lean mobile protocol codec and imports Lucide icons by subpath. This avoids bundling the 12.9 MB strict validator and the unused icon set into every release bundle.
- **Expo prebuilt native libraries**: `[expo-modules-core] Ignoring prebuilt libs: built for RN 0.88.1, installed RN 0.88.2 - building from source` means Expo has no prebuilt binaries for the exact React Native patch in use, so expo-modules-core is compiled from source. Do not downgrade `react-native`; re-check after upgrades with `npx expo install --check`.
- **Garbled javac/Gradle output**: on a GBK console compiler messages can look like mojibake. `plugins/with-gradle-performance.js` already passes `-Dfile.encoding=UTF-8` to the Gradle JVM; if output is still garbled, build from a `chcp 65001` console or set `JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8`.
- **Only build the ABI the phone needs**: `ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android` is much faster.
- **Installing via adb on Xiaomi phones**: when `INSTALL_FAILED_USER_RESTRICTED` is reported, the phone is showing a USB install confirmation dialog — tap "Continue install" on the phone and retry `adb install -r`.
- **Wireless adb with Metro**: `adb reverse tcp:8081 tcp:8081`.
- **SDK not found after prebuild**: `npx expo prebuild` can regenerate the whole `android/` directory and delete `android/local.properties` along with it, after which Gradle reports `SDK location not found`. Set the `ANDROID_HOME` environment variable and this file is no longer needed.
