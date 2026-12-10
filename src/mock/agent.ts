// 模拟 Paseo agent 的一个回合：思考 → 工具调用 →（可能）权限请求 → 流式回复。
// 接入真实 daemon 后由 timeline 订阅替换。
import { useApp } from '@/store/app';
import type { Attachment, NewItem, ToolKind, TimelineItem } from '@/types';

type Script = {
  thinking: string;
  tools: { tool: ToolKind; title: string; input: string; output: string }[];
  permission?: { title: string; tool: ToolKind; detail: string };
  answer: string;
};

const scripts: Script[] = [
  {
    thinking: '用户想了解工作区现状。先同步，再看 git status 和最近的提交，最后归纳。',
    tools: [
      { tool: 'shell', title: 'git pull --rebase --autostash', input: 'git pull --rebase --autostash', output: 'Already up to date.' },
      { tool: 'shell', title: 'git status --short', input: 'git status --short', output: ' M docs/README.md\n?? tmp/scan/' },
      { tool: 'read', title: '读取 docs/README.md', input: 'docs/README.md', output: '…' },
    ],
    answer: `工作区目前有 **1 处未提交的改动**：

- \`docs/README.md\`：索引里新增了一行「2026-12-meeting」

另外 \`tmp/scan/\` 是扫描时的中间产物，不入 git，可以直接删掉。

要我顺手提交这处改动吗？`,
  },
  {
    thinking: '需要运行一个会修改文件的命令，按权限模式要先征得同意。',
    tools: [
      { tool: 'search', title: '搜索 "tmp/" 下的残留文件', input: 'find tmp -type f', output: 'tmp/scan/p1.png\ntmp/scan/p2.png\ntmp/scan/p3.png' },
    ],
    permission: { title: '运行命令', tool: 'shell', detail: 'rm -rf tmp/scan' },
    answer: `已清理 \`tmp/scan/\` 下的 **3 个**中间文件。

\`\`\`bash
$ rm -rf tmp/scan
$ git status --short
 M docs/README.md
\`\`\`

现在只剩一处正常的文档改动。`,
  },
  {
    thinking: '这是一个解释类问题，不需要动文件，直接回答并给出示例。',
    tools: [],
    answer: `可以。思路是这样的：

### 1. 连接
手机和电脑都连到**同一个中继**，之间的消息端到端加密，中继看不到内容。

### 2. 对话
每个对话对应电脑上的一个 agent，它能读写工作区、运行命令、调用技能。

### 3. 权限
agent 想做敏感操作时，会在这里弹出卡片，由你决定**允许**还是**拒绝**。

> 小提示：长按任意一条消息可以复制或选择文字。`,
  },
];

let scriptCursor = 0;
const timers = new Map<string, ReturnType<typeof setTimeout>[]>();
const permissionWaiters = new Map<string, () => void>();
const queues = new Map<string, { text: string; attachments: Attachment[] }[]>();
let uid = 0;
const nid = () => `live${Date.now().toString(36)}${++uid}`;

const st = () => useApp.getState();

function later(convId: string, ms: number, fn: () => void) {
  const h = setTimeout(fn, ms);
  const list = timers.get(convId) ?? [];
  list.push(h);
  timers.set(convId, list);
}

function add(convId: string, item: NewItem) {
  const full = { ...item, id: nid(), createdAt: Date.now() } as TimelineItem;
  st().appendItem(convId, full);
  return full.id;
}

function streamText(convId: string, itemId: string, full: string, done: () => void) {
  let pos = 0;
  const step = () => {
    const n = 2 + Math.floor(Math.random() * 5);
    pos = Math.min(full.length, pos + n);
    st().patchItem(convId, itemId, { text: full.slice(0, pos) } as never);
    if (pos < full.length) later(convId, 24, step);
    else done();
  };
  step();
}

export function isRunning(convId: string) {
  return (timers.get(convId)?.length ?? 0) > 0 || permissionWaiters.has(convId);
}

export function send(convId: string, text: string, attachments: Attachment[]) {
  if (isRunning(convId)) {
    const q = queues.get(convId) ?? [];
    q.push({ text, attachments });
    queues.set(convId, q);
    add(convId, { kind: 'user', text, attachments, queued: true });
    return;
  }
  add(convId, { kind: 'user', text, attachments });
  runTurn(convId);
}

function runTurn(convId: string) {
  const script = scripts[scriptCursor++ % scripts.length];
  const started = Date.now();
  st().setStatus(convId, 'running');

  const finish = () => {
    timers.delete(convId);
    add(convId, { kind: 'turn_end', status: 'completed', durationMs: Date.now() - started });
    st().setStatus(convId, 'idle');
    drainQueue(convId);
  };

  const answer = () => {
    const id = add(convId, { kind: 'assistant', text: '', streaming: true });
    streamText(convId, id, script.answer, () => {
      st().patchItem(convId, id, { streaming: false } as never);
      finish();
    });
  };

  const permission = (next: () => void) => {
    if (!script.permission) return next();
    const pid = add(convId, { kind: 'permission', ...script.permission, status: 'pending' });
    st().setStatus(convId, 'permission');
    timers.delete(convId);
    permissionWaiters.set(convId, () => {
      permissionWaiters.delete(convId);
      const item = st().conversations[convId]?.items.find((i) => i.id === pid);
      st().setStatus(convId, 'running');
      if (item?.kind === 'permission' && item.status === 'denied') {
        later(convId, 500, () => {
          const id = add(convId, { kind: 'assistant', text: '', streaming: true });
          streamText(convId, id, '好的，我不会执行这条命令。还有别的需要我做的吗？', () => {
            st().patchItem(convId, id, { streaming: false } as never);
            finish();
          });
        });
        return;
      }
      const tid = add(convId, { kind: 'tool', tool: script.permission!.tool, title: script.permission!.detail, input: script.permission!.detail, output: '', status: 'running' });
      later(convId, 900, () => {
        st().patchItem(convId, tid, { status: 'done', output: 'ok' } as never);
        next();
      });
    });
  };

  const tools = (i: number, next: () => void) => {
    if (i >= script.tools.length) return next();
    const tool = script.tools[i];
    const tid = add(convId, { kind: 'tool', ...tool, output: '', status: 'running' });
    later(convId, 650 + Math.random() * 600, () => {
      st().patchItem(convId, tid, { status: 'done', output: tool.output } as never);
      later(convId, 120, () => tools(i + 1, next));
    });
  };

  later(convId, 450, () => {
    const thinkId = add(convId, { kind: 'thinking', text: '', done: false });
    const t0 = Date.now();
    streamText(convId, thinkId, script.thinking, () => {
      later(convId, 500, () => {
        st().patchItem(convId, thinkId, { done: true, durationMs: Date.now() - t0 } as never);
        tools(0, () => permission(() => later(convId, 300, answer)));
      });
    });
  });
}

function drainQueue(convId: string) {
  const q = queues.get(convId);
  if (!q?.length) return;
  q.shift();
  const conv = st().conversations[convId];
  const queued = conv?.items.find((i) => i.kind === 'user' && i.queued);
  if (queued) st().patchItem(convId, queued.id, { queued: false } as never);
  setTimeout(() => runTurn(convId), 300);
}

export function respondPermission(convId: string, itemId: string, allow: boolean) {
  st().patchItem(convId, itemId, { status: allow ? 'allowed' : 'denied' } as never);
  const w = permissionWaiters.get(convId);
  if (w) w();
  else {
    // 预置数据里的待批请求：没有挂起的回合，直接收尾
    st().setStatus(convId, 'running');
    setTimeout(() => {
      const id = add(convId, { kind: 'assistant', text: '', streaming: true });
      streamText(convId, id, allow ? '已写入日历，4 项任务都设置了提前一天的提醒。' : '好的，先不写入日历。', () => {
        st().patchItem(convId, id, { streaming: false } as never);
        timers.delete(convId);
        add(convId, { kind: 'turn_end', status: 'completed', durationMs: 4000 });
        st().setStatus(convId, 'idle');
      });
    }, 600);
  }
}

export function cancel(convId: string) {
  for (const h of timers.get(convId) ?? []) clearTimeout(h);
  timers.delete(convId);
  permissionWaiters.delete(convId);
  queues.delete(convId);
  const conv = st().conversations[convId];
  if (!conv) return;
  for (const it of conv.items) {
    if (it.kind === 'assistant' && it.streaming) st().patchItem(convId, it.id, { streaming: false } as never);
    if (it.kind === 'tool' && it.status === 'running') st().patchItem(convId, it.id, { status: 'error' } as never);
    if (it.kind === 'thinking' && !it.done) st().patchItem(convId, it.id, { done: true, durationMs: 1000 } as never);
    if (it.kind === 'permission' && it.status === 'pending') st().patchItem(convId, it.id, { status: 'denied' } as never);
    if (it.kind === 'user' && it.queued) st().patchItem(convId, it.id, { queued: false } as never);
  }
  add(convId, { kind: 'turn_end', status: 'canceled', durationMs: 0 });
  st().setStatus(convId, 'idle');
}
