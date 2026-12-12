/**
 * 斜杠命令候选面板的纯逻辑：何时出面板、怎么筛选排序、选中后输入框变成什么。
 */

export type SlashCommand = {
  name: string;
  description: string;
  argumentHint: string;
  kind?: 'command' | 'skill';
};

/** 面板最多显示几个（约 6 行高度，可滚动）。 */
export const SLASH_PANEL_LIMIT = 20;

/**
 * 需要候选列表时返回第一个词的查询串（不含 `/`），否则返回 null。
 * 只认「输入框以 `/` 开头 + 光标仍在第一个词内」，输入空格或删掉 `/` 就关闭。
 */
export function slashQuery(text: string, cursor?: number): string | null {
  if (!text.startsWith('/')) return null;
  const firstWhitespace = text.search(/\s/);
  const tokenEnd = firstWhitespace < 0 ? text.length : firstWhitespace;
  const position = cursor === undefined ? text.length : Math.min(Math.max(cursor, 0), text.length);
  if (position > tokenEnd) return null;
  return text.slice(1, tokenEnd);
}

/** 前缀匹配排前，其次是子串匹配；都不区分大小写。空查询保持原顺序。 */
export function filterSlashCommands(
  commands: readonly SlashCommand[],
  query: string,
  limit = SLASH_PANEL_LIMIT,
): SlashCommand[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return commands.slice(0, limit);
  const prefix: SlashCommand[] = [];
  const substring: SlashCommand[] = [];
  for (const command of commands) {
    const name = command.name.toLowerCase();
    if (name.startsWith(needle)) prefix.push(command);
    else if (name.includes(needle)) substring.push(command);
  }
  return [...prefix, ...substring].slice(0, limit);
}

/** 选中后输入框的内容：`/name `（带尾随空格，光标落到末尾）。 */
export function commandDraft(name: string): string {
  return `/${name} `;
}
