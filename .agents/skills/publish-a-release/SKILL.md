---
name: publish-a-release
description: "Publish a new Tether release end to end: confirm main is clean, pushed and buildable, create and push an annotated version tag, wait for CI to create the GitHub Release, then write and publish the release notes."
---

# Publish a new release

Use this skill to publish a new Tether release: create and push an annotated version tag, wait for the remote CI to create the GitHub Release, then write user-facing release notes for the new tag and publish them. Use the version the user specified; otherwise infer it from the changes.

## Project facts

- Single git repository, released from `main`. Remote: `origin` (https://github.com/EvATive7/Tether).
- The git tag is the single source of truth for the version. CI (`.github/workflows/release.yml`) reads `VERSION_NAME` from the tag, derives `VERSION_CODE` as `major*10000 + minor*100 + patch`, and `app.config.js` picks both up. Never hard-code a version in `app.json`, `app.config.js` or `android/`.
- Pushing a `v*` tag triggers the workflow: the `create-release` job immediately creates the GitHub Release (body generated automatically); the `build` job then runs the typecheck, lint and unit tests, runs `expo prebuild` and `assembleRelease` (arm64-v8a only), and uploads `app-release.apk` to that release.
- The app ships in 8 languages — English, Simplified Chinese, Traditional Chinese, Japanese, Korean, Spanish, French and German — and `src/i18n/locales/en.json` is the source of truth for UI wording. Release notes are written in English.
- The debug variant (package name `com.evative7.tether.debug`, app name Tether Debug) is for development only; users get the release APK.

## Scope and safety requirements

- Only update the body of the GitHub Release for the target tag after reviewing the full diff of the release.
- Do not change the release title, draft / pre-release state, assets or target commit.
- Tags must be annotated (`git tag -a`), never lightweight.
- Never move or delete a tag that has been pushed. If something goes wrong after pushing, stop and report.

## Process

**Important: after completing each step below, re-read this skill file to make sure the operations are accurate.**

### 1. Confirm main is releaseable

The repository must be in a releaseable state before tagging.

1. Confirm the current branch is `main`. If the work to release is still on another branch, stop and ask whether to merge it first.
2. Confirm the working tree is clean — no uncommitted changes to tracked files. If there are any, stop and report.
3. Fetch `origin` with tags. If `origin/main` has commits that local `main` does not, stop and report. If local `main` has unpushed commits, push them.
4. Check that `README.md` still describes the behaviour being released correctly. If user-visible behaviour has changed since the last tag and the docs contradict it or miss a notable new feature, update the docs, commit, push, then tag.
5. Run the same checks as CI locally: `npx tsc --noEmit && npx expo lint && npm test`, then `npx expo prebuild -p android --no-install` followed by `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` in `android/`. If any of them fail, stop and report; a pushed tag cannot be taken back.

### 2. Create and push the annotated tag

1. Decide the new version number. Follow the user's choice of version or bump strategy; otherwise infer it from semantic versioning based on the latest tag (`git tag -l --sort=-v:refname`) and the changes in this release: a new user-visible feature bumps minor, fixes only bump patch. If there is no tag yet, ask the user for the first version number.
2. Create the annotated tag:
   ```
   git tag -a v<version> -m "Release v<version>"
   ```
3. Push the tag: `git push origin v<version>`.

### 3. Write the release notes

Draft them right after pushing — CI runs in the background while you write.

1. Sync the remote tags and determine the comparison range: the target is the new `v<version>`, the baseline is the tag immediately before it. Confirm both resolve. For a first version without a baseline, the range is the entire history up to `v<version>`, and the body should only summarise what this version offers.
2. Read the commits and the file diff between the two tags in full and understand the relevant implementation; do not rely on commit titles alone. For every potentially user-visible change, focus on UI copy (`src/i18n/locales/en.json`), user flows, settings behaviour, pairing and connection, conversations and messages, attachments, model / thinking / permission switching, docs that describe supported behaviour, and user-visible error handling.
3. Write the release notes draft to a temporary Markdown file outside the repository, following the [template](references/release-notes-template.md), the [example](references/release-notes-example.md) and the content rules below.

- Organise the content by what actually changed in this release, following the [template](references/release-notes-template.md) and the [example](references/release-notes-example.md).
- Only include externally perceivable changes, described from the user's point of view as concrete capabilities or outcomes: new capabilities, experience improvements, fixes for user-visible problems. Exclude refactors, tests, CI, packaging, dependencies, internal architecture, anything only visible in the debug variant, and other engineering changes unless they directly affect the user experience. Keep each entry short and specific. Do not include commit IDs, PR numbers, file names, module names or implementation details.
- **When a single feature was iterated on or fixed later within this release, merge the related commits into one entry that describes only the final net effect — do not expose intermediate development steps or superseded states.** Approaches tried and reverted within this release are not changes at all.
- Only problems that existed in an earlier release count as "fixes". Problems introduced and fixed within this release are not mentioned.
- Use the app's own UI wording for buttons, settings and modes, based on the strings in `src/i18n/locales/en.json` and the README.
- Only keep sections that have content. When a section has no related changes, omit both its heading and its content. Do not use placeholder text and do not add internal changes just to fill a section.
- End with the comparison link: `**Full changelog**: https://github.com/EvATive7/Tether/compare/v<previous>...v<version>`. Omit this line for a first version without a baseline.

### 4. Wait for CI to create the release

1. Poll `gh release view v<version>` for the release created by the remote CI until it appears. Stop polling as soon as the release exists — publishing the body only needs the release to exist, not the build to finish.

### 5. Publish and verify

1. Review the draft written in step 3 before publishing.
2. Use `gh release edit v<version> --notes-file <draft>` to update only the release body.
3. Read the target release, confirm the published body matches what you intended, then delete the temporary Markdown file.
4. Check the workflow run for that tag (`gh run list --workflow release.yml`). If `build` has finished, confirm it succeeded and that `app-release.apk` is among the assets; if it is still running, say so; if it failed, report the failing step.
5. Report the comparison range, the release link, the build status and a summary of the user-visible changes that were published.
