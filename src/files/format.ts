/**
 * Pure helpers for file sizes, display modes, names, errors and line splitting.
 */

/** Offer download only above the preview size limit. */
export const FILE_PREVIEW_MAX_BYTES = 2 * 1024 * 1024;
/** Download size limit. */
export const FILE_DOWNLOAD_MAX_BYTES = 50 * 1024 * 1024;

export type FileKind = 'text' | 'image' | 'binary';
export type FileViewMode = 'text' | 'markdown' | 'image' | 'binary' | 'too_large';

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx']);

/** Last path segment including support for Windows separators. */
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

/** Download oversized files, show images directly and render .md as Markdown by default. */
export function fileViewMode(input: { kind: FileKind; path: string; size: number }): FileViewMode {
  if (input.size > FILE_PREVIEW_MAX_BYTES) return 'too_large';
  if (input.kind === 'image') return 'image';
  if (input.kind === 'binary') return 'binary';
  return MARKDOWN_EXTENSIONS.has(fileExtension(input.path)) ? 'markdown' : 'text';
}

/** Stable user-facing error code. Raw details can appear below it. */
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

/** Preserve empty lines and strip carriage returns from CRLF. */
export function splitLines(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split('\n');
}

/** Format file sizes with localized decimal separators. */
export function formatBytes(bytes: number, locale: string): string {
  const format = (value: number, maximumFractionDigits: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value);
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${format(bytes, 0)} B`;
  if (bytes < 1024 * 1024) return `${format(bytes / 1024, 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${format(bytes / 1024 / 1024, 1)} MB`;
  return `${format(bytes / 1024 / 1024 / 1024, 1)} GB`;
}
