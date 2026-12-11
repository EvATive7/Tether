---
name: publish-a-release
description: "端到端发布 Tether 新版本：确认 main 干净、已推送且能构建，创建并推送附注版本 tag，等 CI 创建 GitHub Release，再撰写并发布 Release Notes。"
---

# 发布新版本

用这个 skill 发布 Tether 的新版本：创建并推送附注版本 tag，等远端 CI 创建 GitHub Release，然后为新 tag 撰写面向用户的 Release Notes 并发布。用户指定了版本就用它，否则根据改动推断。

## 项目事实

- 单个 Git 仓库，从 `main` 发布。远端：`origin`（https://github.com/EvATive7/Tether）。
- Git tag 是版本号的唯一来源。CI（`.github/workflows/release.yml`）从 tag 取 `VERSION_NAME`，按 `major*10000 + minor*100 + patch` 算出 `VERSION_CODE`，由 `app.config.js` 读入。不要在 `app.json`、`app.config.js` 或 `android/` 里手写版本号。
- 推送 `v*` tag 会触发工作流：`create-release` 任务立刻创建 GitHub Release（正文自动生成）；`build` 任务随后执行类型检查、lint、单元测试，`expo prebuild` 后 `assembleRelease`（仅 arm64-v8a），把 `app-release.apk` 上传到该 Release。
- 面向用户的语言是简体中文（App 界面、README 都是中文），Release Notes 只写简体中文。
- debug 变体（包名 `com.evative7.tether.debug`、应用名 Tether Debug）只用于开发，用户拿到的是 release APK。

## 范围与安全要求

- 只有在完整审阅版本差异之后，才更新目标 tag 对应 GitHub Release 的正文。
- 不修改 Release 的标题、草稿 / 预发布状态、附件或目标提交。
- tag 必须是附注 tag（`git tag -a`），不能是轻量 tag。
- 已推送的 tag 不移动、不删除。推送后出了问题，停下来报告。

## 流程

**重要：完成以下每一步后，都必须重新阅读本 skill 文件，确保操作准确。**

### 1. 确认 main 可以发布

打 tag 之前，仓库必须处于可发布状态。

1. 确认当前分支是 `main`。要发布的工作还在其他分支上时，停下来问是否先合并。
2. 确认工作区干净——已跟踪文件没有未提交改动。有的话停下来报告。
3. 带 tag 拉取 `origin`。`origin/main` 有本地 `main` 没有的提交时，停下来报告。本地有未推送的提交时，推送。
4. 检查 `README.md` 是否仍正确描述要发布的行为。自上个 tag 以来用户可见的行为变了，而文档与之矛盾或漏了显著的新功能时，更新文档、提交、推送后再打 tag。
5. 在本地跑 CI 的同样检查：`npx tsc --noEmit && npx expo lint && npm test`，再 `npx expo prebuild -p android --no-install` 后在 `android/` 下 `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`。失败就停下来报告；推送出去的 tag 收不回来。

### 2. 创建并推送附注 tag

1. 确定新版本号。用户指定了版本或升级策略就照做；否则根据最新 tag（`git tag -l --sort=-v:refname`）和本次改动，按语义化版本推断：有新的用户可见功能升 minor，只有修复升 patch。还没有任何 tag 时，问用户首个版本号。
2. 创建附注 tag：
   ```
   git tag -a v<version> -m "Release v<version>"
   ```
3. 推送 tag：`git push origin v<version>`。

### 3. 撰写 Release Notes

推送 tag 后马上起草——CI 在后台跑，你同时写。

1. 同步远端 tag，确定比较范围：目标是新的 `v<version>`，基线是它之前紧邻的 tag。确认两者都能解析。首个版本没有基线时，范围是到 `v<version>` 为止的全部历史，正文只概述这一版提供的功能。
2. 完整查看两个 tag 之间的提交和文件差异，深入理解相关实现，不要只看提交标题。对每个可能用户可见的改动，重点看界面文案（`src/` 下的中文字符串）、用户操作流程、设置行为、配对与连接、对话与消息、附件、模型 / 思考 / 权限切换、支持行为的文档，以及用户可见的错误处理。
3. 按[模板](references/release-notes-template.md)和[示例](references/release-notes-example.md)以及下面的内容规则，把 Release Notes 草稿写到仓库外的临时 Markdown 文件。

- 按本版的实际改动组织内容，参照[模板](references/release-notes-template.md)和[示例](references/release-notes-example.md)。
- 只写外部可感知的改动，从用户角度描述具体能力或结果：新能力、体验改进、用户可见问题的修复。排除重构、测试、CI、打包、依赖、内部架构、仅 debug 变体可见的内容及其他工程改动，除非它们直接影响用户体验。每条简洁具体。不写提交 ID、PR 编号、文件名、模块名或实现细节。
- **同一功能在本版内多次迭代或后续修正时，把相关提交合并成一条，只描述最终的净效果——不暴露中间开发步骤或被取代的状态。** 本版内试过又回退的做法根本不算改动。
- 只有在之前的发布中就存在的问题才算“修复”。本版内引入又修好的问题不提。
- 按钮、设置和模式用 App 自己的界面用词，以 `src/` 里的字符串和 README 为准。
- 只保留有内容的分类。某分类没有相关改动时，标题和内容一起省略。不用占位文字，不为了凑分类加内部改动。
- 结尾写比较链接：`**完整变更**：https://github.com/EvATive7/Tether/compare/v<previous>...v<version>`。首个版本没有基线时省略这一行。

### 4. 等 CI 创建 Release

1. 用 `gh release view v<version>` 轮询远端 CI 创建的 Release，直到它出现。Release 一出现就停止轮询——发布正文只需要 Release 存在，不需要等构建完成。

### 5. 发布并核对

1. 发布前检查第 3 步写好的草稿。
2. 用 `gh release edit v<version> --notes-file <草稿>` 只更新 Release 正文。
3. 读取目标 Release，确认发布的正文与预期一致，然后删除临时 Markdown 文件。
4. 查看该 tag 的工作流运行（`gh run list --workflow release.yml`）。`build` 已结束时，确认成功且附件里有 `app-release.apk`；还在跑就如实说明；失败就报告失败的步骤。
5. 报告比较范围、Release 链接、构建状态，以及已发布的用户可见改动摘要。
