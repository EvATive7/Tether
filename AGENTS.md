# Tether

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#pitfalls) for build and install pitfalls.

- The skills in `.agents/skills` and `.claude/skills` must stay identical — change one and copy it to the other.
- Publish a new version with the `publish-a-release` skill.
- Code comments are written in English.

## Build variants

| Setting | Release | Staging | Debug |
| :--- | :--- | :--- | :--- |
| **Package name (Application ID)** | `com.evative7.tether` | `com.evative7.tether.staging` | `com.evative7.tether.debug` |
| **App name** | `Tether` | `Tether Staging` | `Tether Debug` |

All three can be installed on the same phone and share the same icon. They are generated at prebuild time by `plugins/with-build-variants.js` (`debugOptimized` inherits from `debug`; `staging` inherits from `release`: embedded JS, R8 and the same signing rules, just a different package name). Unless the user says otherwise, build and run the debug variant. Use staging (`./gradlew assembleStaging`) for a standalone test build that does not need Metro.

## Release tag

Release tags must be annotated (`git tag -a v0.3.0 -m "Release v0.3.0"`), never lightweight tags.

## Version management

The git tag is the single source of truth for the version number. During a release build CI reads `VERSION_NAME` from the tag and derives `VERSION_CODE` from it (formula: `major*10000 + minor*100 + patch`, e.g. `v0.3.0` → `300`), which `app.config.js` picks up. Never hard-code `version` / `versionCode` in `app.json`, `app.config.js` or `android/`; local builds don't have those variables and show the `0.0.0` placeholder.

Release signing: CI decodes the `KEYSTORE_BASE64` secret into `android/app/release.jks` and signs with `KEYSTORE_PASSWORD` / `KEY_ALIAS` / `KEY_PASSWORD`; when there is no `release.jks` locally, release falls back to debug signing.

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

## Build performance

Local Android builds are tuned by generated config — never edit `android/` by hand:

- `plugins/with-short-object-paths.js` stages each module's C++ intermediates under `~/.tcxx/<hash>` (override the parent with `TETHER_CXX_DIR`), so the Windows 260-character limit and `%TEMP%` cleanup cannot break native builds. `-DCMAKE_OBJECT_PATH_MAX` is gone: CMake ignores it and it never helped.
- `plugins/with-gradle-performance.js` sets `org.gradle.jvmargs` (6 GB heap, UTF-8 output), `org.gradle.caching`, `org.gradle.parallel` and `kotlin.daemon.jvmargs`.
- `metro.config.js` keeps Metro's cache in `<project>/.metro-cache` (gitignored) instead of `%TEMP%`.
- CI: tag builds can only read caches saved from `main`, so `.github/workflows/warm-gradle-cache.yml` builds the release APK on `main` (on build-input changes and twice a week) and saves Gradle User Home, ccache and the Metro cache. Both workflows set up through `.github/actions/setup-android-build` so their cache keys match. `plugins/with-ccache.js` routes native compilation through ccache only when `TETHER_CCACHE` is set, so local builds are unaffected.

JS-only changes never need a native rebuild: install the debug variant once, then iterate with `npx expo start --dev-client`. See the pitfalls in docs/DEVELOPMENT.md for the Microsoft Defender exclusions.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Internationalization

The app ships in 8 languages: English (source and fallback), Simplified Chinese, Traditional Chinese, Japanese, Korean, Spanish, French and German.

- Translation is done with **i18next** + **react-i18next**; the device locale comes from **expo-localization** and language resolution lives in `src/i18n/resolve.ts`.
- `src/i18n/locales/en.json` is the source of truth for keys. Every locale file (`en`, `zh-Hans`, `zh-Hant`, `ja`, `ko`, `es`, `fr`, `de`) must be updated in the same change — keys, nesting and `{{placeholders}}` must match `en.json` exactly, and plural keys need all forms the language uses (`_one` / `_other`).
- No hard-coded user-visible strings: JSX text, placeholders, accessibility labels, toasts and alert buttons all go through `t()`. ESLint fails CJK literals in `src/**` (`no-restricted-syntax`, see `eslint.config.js`).
- The data layer stores codes, never translated text: timeline items use `LocalizedText` (`{ key, params }` for labels, `{ text }` for raw data) and errors carry stable codes that the UI translates. Persisted caches therefore survive a language switch.
- The language is a setting (`settings.language`: `'system'` or one of the 8 codes) persisted with the other settings. Switching applies immediately without a restart; `'system'` re-resolves whenever the device locale changes.
- Native strings: permission descriptions live in `locales/native/<lang>.json` and are written to iOS `InfoPlist.strings` through the `locales` map in the app config. `supportedLocales` on the `expo-localization` plugin makes the 8 languages selectable in the OS per-app language settings.
- Product and protocol terms stay untranslated in every language: Tether, Paseo, agent, Provider names (Claude Code / Codex / Pi).

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
