// 原型用的假数据。接入 Paseo 后由 daemon 返回的真实数据替换。
import type { Conversation, Host, NewItem, Provider, TimelineItem, Workspace } from '@/types';

export const hosts: Host[] = [
  { id: 'h-desk', name: '台式机', platform: 'windows', online: true, relay: 'relay.paseo.sh' },
  { id: 'h-surface', name: '笔记本', platform: 'windows', online: true, relay: 'relay.paseo.sh' },
  { id: 'h-mac', name: 'Mac', platform: 'mac', online: false, relay: 'relay.paseo.sh' },
];

export const workspaces: Workspace[] = [
  { id: 'w-desk-my', hostId: 'h-desk', name: 'notes', path: 'C:\\Users\\me\\notes' },
  { id: 'w-desk-tether', hostId: 'h-desk', name: 'tether', path: 'C:\\Users\\me\\code\\tether' },
  { id: 'w-desk-demo', hostId: 'h-desk', name: 'demo', path: 'C:\\Users\\me\\code\\demo' },
  { id: 'w-surface-my', hostId: 'h-surface', name: 'notes', path: 'C:\\Users\\me\\notes' },
  { id: 'w-mac-my', hostId: 'h-mac', name: 'notes', path: '/Users/me/notes' },
];

export const providers: Provider[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    models: [
      { id: 'opus', name: 'Opus 5.5', description: '最强，适合复杂任务' },
      { id: 'sonnet', name: 'Sonnet 5.5', description: '日常首选，快且聪明' },
      { id: 'haiku', name: 'Haiku 5.5', description: '最快，适合简单问题' },
    ],
    thinking: [
      { id: 'low', name: '低' },
      { id: 'medium', name: '中' },
      { id: 'high', name: '高' },
      { id: 'max', name: '最高' },
    ],
    modes: [
      { id: 'default', name: '默认', description: '敏感操作前询问' },
      { id: 'acceptEdits', name: '自动接受编辑', description: '改文件不询问，运行命令仍询问' },
      { id: 'plan', name: '计划', description: '只读，先给出方案' },
      { id: 'bypass', name: '全部放行', description: '不再询问任何权限' },
    ],
  },
  {
    id: 'codex',
    name: 'Codex',
    models: [
      { id: 'gpt-main', name: 'GPT-5.5', description: '通用编程模型' },
      { id: 'gpt-mini', name: 'GPT-5.5 Mini', description: '更快、更省' },
    ],
    thinking: [
      { id: 'low', name: '低' },
      { id: 'medium', name: '中' },
      { id: 'high', name: '高' },
    ],
    modes: [
      { id: 'auto', name: '自动', description: '工作区内自由读写' },
      { id: 'read-only', name: '只读', description: '只读文件，不做修改' },
      { id: 'full', name: '完全访问', description: '不受限制' },
    ],
  },
  {
    id: 'pi',
    name: 'Pi',
    models: [{ id: 'pi-default', name: '默认模型', description: '使用 Pi 的配置' }],
    thinking: [
      { id: 'off', name: '关' },
      { id: 'on', name: '开' },
    ],
    modes: [{ id: 'default', name: '默认' }],
  },
];

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const now = Date.now();

let seq = 0;
const id = () => `m${++seq}`;

function t(items: NewItem[], at: number): TimelineItem[] {
  return items.map((it, i) => ({ ...it, id: id(), createdAt: at + i * 1000 }) as TimelineItem);
}

const richAnswer = `本机组件都已就位，只有一项需要你留意：

## 检查结果

| 组件 | 状态 |
|---|---|
| Git | ✅ 已是最新 |
| Node.js | ✅ 版本符合 |
| Android SDK | ✅ Ready |
| Paseo | ⚠️ 有 1 处本机改动 |

**Paseo** 的 \`config.json\` 和共享版相比多了一个本机字段：

\`\`\`json
"relay": {
  "enabled": true,
  "endpoint": "relay.example.com:443",
  "useTls": true
}
\`\`\`

这是本机专属配置，按约定**不写回**共享配置，所以不算漂移。

接下来我会：
1. 把「上次全部就位」日期更新为今天
2. 写一条变更记录
3. 提交并推送

需要我继续吗？`;

export const conversations: Conversation[] = [
  {
    id: 'c1',
    hostId: 'h-desk',
    workspaceId: 'w-desk-my',
    title: '检查本机组件是否就位',
    config: { provider: 'claude', modelId: 'opus', thinkingId: 'high', modeId: 'default' },
    updatedAt: now - 12 * MIN,
    status: 'idle',
    items: t(
      [
        { kind: 'user', text: '检查一下这台机器的组件是否都就位了' },
        {
          kind: 'thinking',
          text: '先 git pull，然后读组件 README 找到本机「上次全部就位」的日期，再看之后改过哪些组件文档，逐项按应有状态检查。',
          done: true,
          durationMs: 6200,
        },
        { kind: 'tool', tool: 'shell', title: 'git pull --rebase --autostash', input: 'git pull --rebase --autostash', output: 'Already up to date.', status: 'done' },
        { kind: 'tool', tool: 'read', title: '读取 docs/setup.md', input: 'docs/setup.md', output: '| 机器 | 组件 | 上次全部就位 |\n|---|---|---|\n| 台式机 | Git、Node.js、Android SDK、Paseo | 2026-12-04 |', status: 'done' },
        { kind: 'tool', tool: 'search', title: '搜索 2026-12-04 之后的组件改动', input: 'git log --since=2026-12-04 -- docs', output: '3 commits', status: 'done' },
        { kind: 'tool', tool: 'shell', title: 'git status', input: 'git status --short', output: '(no output)', status: 'done' },
        { kind: 'tool', tool: 'shell', title: 'paseo provider diagnostic claude', input: 'paseo provider diagnostic claude', output: 'Status: Ready', status: 'done' },
        { kind: 'assistant', text: richAnswer },
        { kind: 'turn_end', status: 'completed', durationMs: 48_000 },
      ],
      now - 14 * MIN,
    ),
  },
  {
    id: 'c2',
    hostId: 'h-desk',
    workspaceId: 'w-desk-my',
    title: '整理这周的发布计划',
    config: { provider: 'claude', modelId: 'sonnet', thinkingId: 'medium', modeId: 'default' },
    updatedAt: now - 2 * HOUR,
    status: 'permission',
    items: t(
      [
        { kind: 'user', text: '帮我把这周各项任务的截止时间整理一下，写进日历' },
        { kind: 'tool', tool: 'read', title: '读取 docs/roadmap.md', input: 'docs/roadmap.md', output: '…', status: 'done' },
        { kind: 'tool', tool: 'web', title: '查询 GitHub 里程碑', input: 'gh issue list --milestone current', output: '4 issues', status: 'done' },
        {
          kind: 'assistant',
          text: '这周一共有 **4 项**任务：\n\n- 周二 23:59 · 修复登录页崩溃\n- 周三 12:00 · 完成设置页改版\n- 周四 17:00 · 补充接口文档\n- 周五 23:59 · 发布 0.3 测试版\n\n我准备把它们写进日历，并各加一个提前一天的提醒。',
        },
        {
          kind: 'permission',
          title: '写入日历',
          tool: 'shell',
          detail: 'uv run .agents/skills/my-calendar/scripts/cal.py add --batch week50.json',
          status: 'pending',
        },
      ],
      now - 2 * HOUR - 3 * MIN,
    ),
  },
  {
    id: 'c3',
    hostId: 'h-desk',
    workspaceId: 'w-desk-my',
    title: '把这张白板照片转成文字并归档',
    config: { provider: 'claude', modelId: 'sonnet', thinkingId: 'medium', modeId: 'acceptEdits' },
    updatedAt: now - 26 * HOUR,
    status: 'idle',
    items: t(
      [
        {
          kind: 'user',
          text: '这是今天会议的白板，帮我转成文字归档',
          attachments: [
            { id: 'a1', kind: 'image', name: 'notice.jpg', mimeType: 'image/jpeg', size: 412_000, uri: 'https://picsum.photos/id/1067/900/1200', width: 900, height: 1200 },
          ],
        },
        { kind: 'tool', tool: 'read', title: '识别图片文字', input: 'notice.jpg', output: '…', status: 'done' },
        { kind: 'tool', tool: 'edit', title: '新建 notes/2026-12-meeting.md', input: '+ 28 行', output: 'ok', status: 'done' },
        { kind: 'assistant', text: '已转写并归档到 `notes/2026-12-meeting.md`。\n\n要点：**12 月 20 日前**需要提交设计评审。我已经把这个截止加进了日历。' },
        { kind: 'turn_end', status: 'completed', durationMs: 31_000 },
      ],
      now - 26 * HOUR,
    ),
  },
  {
    id: 'c4',
    hostId: 'h-desk',
    workspaceId: 'w-desk-my',
    title: '中继服务器证书什么时候到期',
    config: { provider: 'codex', modelId: 'gpt-main', thinkingId: 'medium', modeId: 'auto' },
    updatedAt: now - 3 * DAY,
    status: 'idle',
    items: t(
      [
        { kind: 'user', text: '中继服务器的证书什么时候到期？' },
        { kind: 'tool', tool: 'shell', title: 'openssl s_client …', input: 'echo | openssl s_client -connect relay.example.com:443 2>/dev/null | openssl x509 -noout -enddate', output: 'notAfter=Feb 18 03:12:44 2027 GMT', status: 'done' },
        { kind: 'assistant', text: '证书到期时间是 **2027-02-18**，由 Caddy 自动续期，不用手动处理。' },
        { kind: 'turn_end', status: 'completed', durationMs: 9_000 },
      ],
      now - 3 * DAY,
    ),
  },
  {
    id: 'c5',
    hostId: 'h-desk',
    workspaceId: 'w-desk-my',
    title: '这周的周报',
    config: { provider: 'claude', modelId: 'opus', thinkingId: 'high', modeId: 'default' },
    updatedAt: now - 9 * DAY,
    status: 'idle',
    items: t(
      [
        { kind: 'user', text: '写一下这周的周报' },
        { kind: 'assistant', text: '好的，这是本周的周报草稿：\n\n> 本周主要完成了聊天页的滚动优化，并修复了两个崩溃……\n\n需要我按团队模板的格式再整理一份吗？' },
        { kind: 'turn_end', status: 'completed', durationMs: 22_000 },
      ],
      now - 9 * DAY,
    ),
  },
  {
    id: 'c6',
    hostId: 'h-desk',
    workspaceId: 'w-desk-tether',
    title: '给聊天页加滚到底部按钮',
    config: { provider: 'codex', modelId: 'gpt-main', thinkingId: 'high', modeId: 'auto' },
    updatedAt: now - 40 * MIN,
    status: 'idle',
    items: t(
      [
        { kind: 'user', text: '聊天页加一个滚到底部的按钮，离开底部时淡入' },
        { kind: 'tool', tool: 'edit', title: '编辑 src/chat/ChatList.tsx', input: '+ 24 −3', output: 'ok', status: 'done' },
        { kind: 'assistant', text: '已添加。按钮用 `onEndVisible` 驱动显隐，动画跑在 UI 线程上。' },
        { kind: 'turn_end', status: 'completed', durationMs: 64_000 },
      ],
      now - 40 * MIN,
    ),
  },
  {
    id: 'c7',
    hostId: 'h-surface',
    workspaceId: 'w-surface-my',
    title: '同步一下本机 dotfiles',
    config: { provider: 'pi', modelId: 'pi-default', thinkingId: 'on', modeId: 'default' },
    updatedAt: now - 5 * HOUR,
    status: 'idle',
    items: t(
      [
        { kind: 'user', text: '同步一下这台机器的 dotfiles' },
        { kind: 'tool', tool: 'shell', title: 'git status', input: 'git status --short', output: '(no output)', status: 'done' },
        { kind: 'assistant', text: '本机配置和 notes 里的源文件一致，不需要同步。' },
        { kind: 'turn_end', status: 'completed', durationMs: 12_000 },
      ],
      now - 5 * HOUR,
    ),
  },
];
