/**
 * Pure slash suggestion logic for visibility, ranking and replacing composer input.
 */

export type SlashCommand = {
  name: string;
  description: string;
  argumentHint: string;
  kind?: 'command' | 'skill';
};

/** Suggestion limit for a scrollable panel about six rows tall. */
export const SLASH_PANEL_LIMIT = 20;

/**
 * Return the first word without its slash when suggestions apply, otherwise null.
 * Require a leading slash and the cursor in the first word. Close on space or slash removal.
 */
export function slashQuery(text: string, cursor?: number): string | null {
  if (!text.startsWith('/')) return null;
  const firstWhitespace = text.search(/\s/);
  const tokenEnd = firstWhitespace < 0 ? text.length : firstWhitespace;
  const position = cursor === undefined ? text.length : Math.min(Math.max(cursor, 0), text.length);
  if (position > tokenEnd) return null;
  return text.slice(1, tokenEnd);
}

/** Rank prefixes before substrings case-insensitively. Preserve order for empty queries. */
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

/** Insert /name with a trailing space and move the cursor to the end. */
export function commandDraft(name: string): string {
  return `/${name} `;
}
