# Tether

动手前先读 [docs/design.md](docs/design.md)：已定的产品决定、交互规格和性能做法都在那里，改动不要违背；决定有变时同步更新该文档。构建与安装的坑见 [README](README.md#坑)。

- `.agents/skills` 和 `.claude/skills` 里的 skill 必须保持一致，改一边就同步另一边。
- 发布新版本用 `publish-a-release` skill。

## 构建变体

| 配置 | Release | Debug |
| :--- | :--- | :--- |
| **包名（Application ID）** | `com.evative7.tether` | `com.evative7.tether.debug` |
| **应用名** | `Tether` | `Tether Debug` |

两者可同装一台手机，图标共用。由 `plugins/with-build-variants.js` 在 prebuild 时生成（debugOptimized 继承 debug）。用户没有特别说明时，构建和运行都用 debug 变体。

## Release Tag

Release tag 必须是附注 tag（`git tag -a v0.3.0 -m "Release v0.3.0"`），不能是轻量 tag。

## 版本管理

Git tag 是版本号的唯一来源。CI 在发布构建时从 tag 取出 `VERSION_NAME`，并推出 `VERSION_CODE`（公式：`major*10000 + minor*100 + patch`，如 `v0.3.0` → `300`），由 `app.config.js` 读入。不要在 `app.json`、`app.config.js` 或 `android/` 里手写 `version` / `versionCode`；本地构建没有这两个变量，显示占位的 `0.0.0`。

发布签名：CI 把 secrets `KEYSTORE_BASE64` 解码为 `android/app/release.jks`，并以 `KEYSTORE_PASSWORD` / `KEY_ALIAS` / `KEY_PASSWORD` 签名；本地没有 `release.jks` 时 release 退回 debug 签名。

This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
