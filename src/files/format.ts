/**
 * 文件查看 / 浏览的纯函数：大小、展示模式、文件名、错误码、行拆分。
 */

/** 预览上限：超过这个大小不再读内容，只提供下载。 */
export const FILE_PREVIEW_MAX_BYTES = 2 * 1024 * 1024;
/** 下载上限。 */
export const FILE_DOWNLOAD_MAX_BYTES = 50 * 1024 * 1024;

export type FileKind = 'text' | 'image' | 'binary';
export type FileViewMode = 'text' | 'markdown' | 'image' | 'binary' | 'too_large';

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx']);

/** 路径最后一段（兼容 Windows 反斜杠）。 */
export function fileNameOf(path: string): string {
  const trimmed = path.trim().replace(/[\\/]+$/, '');
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return index < 0 ? trimmed : trimmed.slice(index + 1);
}

export function fileExtension(path: string): string {
  const name = fileNameOf(path);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** 文件内容怎么展示：过大只看下载，图片走图片视图，`.md` 默认渲染 Markdown。 */
export function fileViewMode(input: { kind: FileKind; path: string; size: number }): FileViewMode {
  if (input.size > FILE_PREVIEW_MAX_BYTES) return 'too_large';
  if (input.kind === 'image') return 'image';
  if (input.kind === 'binary') return 'binary';
  return MARKDOWN_EXTENSIONS.has(fileExtension(input.path)) ? 'markdown' : 'text';
}

/** 用户可见的稳定错误码；原始错误文本仍可展示在下方。 */
export type FileErrorCode = 'offline' | 'not_found' | 'permission' | 'too_large' | 'unknown';

const ERROR_PATTERNS: [FileErrorCode, RegExp][] = [
  ['offline', /host_offline|disconnected|connection/i],
  ['too_large', /too large|too_large|exceed|maximum|maxBytes|E?FILE_TOO_LARGE/i],
  ['not_found', /not found|no such file|ENOENT|missing/i],
  ['permission', /permission|EACCES|EPERM|denied/i],
];

export function fileErrorCode(message: string): FileErrorCode {
  for (const [code, pattern] of ERROR_PATTERNS) {
    if (pattern.test(message)) return code;
  }
  return 'unknown';
}

/** 按行拆开（保留空行），去掉 CRLF 的 `\r`。 */
export function splitLines(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split('\n');
}

/** 文件大小（跟随当前语言格式化小数分隔符）。 */
export function formatBytes(bytes: number, locale: string): string {
  const format = (value: number, maximumFractionDigits: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value);
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${format(bytes, 0)} B`;
  if (bytes < 1024 * 1024) return `${format(bytes / 1024, 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${format(bytes / 1024 / 1024, 1)} MB`;
  return `${format(bytes / 1024 / 1024 / 1024, 1)} GB`;
}
