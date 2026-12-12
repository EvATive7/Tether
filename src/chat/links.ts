/**
 * 聊天里点到的链接分类与路径识别。全部是纯函数，不依赖 React / store。
 *
 * 只有 http / https / mailto 允许交给浏览器；其它协议（javascript:、file:、intent: …）只允许复制。
 * 不带协议的相对 / 本地路径不交给浏览器，直接走文件查看页。
 */

export type LinkKind = 'web' | 'mail' | 'file' | 'blocked';

export type ClassifiedLink = {
  kind: LinkKind;
  /** 原始 href（已 trim，未解码）。 */
  href: string;
  /** web / mail：主机（含端口；保留原字符，不做 punycode 转换）。 */
  host?: string;
  /** file：解码后的路径（已去掉行号后缀）。 */
  path?: string;
  /** file：1 起的行号。 */
  line?: number;
  /** blocked：被拒绝的协议名（小写）。 */
  scheme?: string;
};

const SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;

/** 协议名；Windows 盘符（`C:\`、`C:/`）不是协议。 */
function schemeOf(value: string): string | undefined {
  if (/^[A-Za-z]:[\\/]/.test(value)) return undefined;
  return value.match(SCHEME)?.[1]?.toLowerCase();
}

/** 行号后缀：`a.ts:42`、`a.ts:42:7`、`a.md#L7`、`a.ts#L3-L9`。 */
const LINE_SUFFIXES = [/^(.*?)#L(\d+)(?:-L?\d+)?$/, /^(.*?):(\d+)(?::\d+)?$/];

/** 相对 / 本地路径允许的扩展名（大小写不敏感）。保守白名单，避免把 `a.b` 之类当路径。 */
const FILE_EXTENSIONS = new Set([
  'bash', 'c', 'cfg', 'conf', 'cpp', 'cs', 'css', 'csv', 'cts', 'env', 'go', 'gradle', 'h', 'hpp',
  'htm', 'html', 'ini', 'java', 'jpeg', 'jpg', 'js', 'json', 'jsx', 'kt', 'kts', 'less', 'lock',
  'log', 'md', 'mdx', 'mjs', 'mts', 'php', 'plist', 'png', 'properties', 'py', 'rb', 'rs', 'scss',
  'sh', 'sql', 'svg', 'swift', 'toml', 'ts', 'tsv', 'tsx', 'txt', 'vue', 'webp', 'xml', 'yaml', 'yml',
  'zip',
]);

/** 解码失败（非法 `%` 序列）时保留原文。 */
function decodePath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * 拆出行号后缀。拆不出时返回整串。两段式 `path:line:col` 只取行号。
 */
export function splitLineSuffix(input: string): { path: string; line?: number } {
  for (const pattern of LINE_SUFFIXES) {
    const match = input.match(pattern);
    if (!match) continue;
    const path = match[1] ?? '';
    const line = Number(match[2]);
    if (!path || !Number.isFinite(line) || line <= 0) continue;
    return { path, line };
  }
  return { path: input };
}

/**
 * href 里的主机名：去掉协议、用户信息和路径 / 查询 / 片段，保留端口与原始字符。
 * `mailto:a@b.com` 取 `b.com`。
 */
export function hostOf(href: string): string {
  const withoutScheme = href.replace(SCHEME, '').replace(/^\/\//, '');
  const authority = withoutScheme.split(/[/?#]/, 1)[0] ?? '';
  const at = authority.lastIndexOf('@');
  return at >= 0 ? authority.slice(at + 1) : authority;
}

export function classifyLink(raw: string): ClassifiedLink {
  const href = raw.trim();
  const scheme = schemeOf(href);
  if (!scheme) {
    const decoded = decodePath(href);
    const { path, line } = splitLineSuffix(decoded);
    if (!path) return { kind: 'blocked', href };
    return { kind: 'file', href, path, ...(line === undefined ? {} : { line }) };
  }
  if (scheme === 'http' || scheme === 'https') return { kind: 'web', href, host: hostOf(href) };
  if (scheme === 'mailto') return { kind: 'mail', href, host: hostOf(href) };
  return { kind: 'blocked', href, scheme };
}

/** 看起来像文件路径的行内代码。保守判断：不认 `foo()`、`a.b`、`npm install`。 */
export function looksLikeFilePath(raw: string): boolean {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return false;
  // 协议、URL、命令行参数、代码片段一律不认。
  if (schemeOf(text) !== undefined || text.startsWith('-') || text.startsWith('#') || text.startsWith('@')) return false;
  if (/[()[\]{}<>"'`,;|*?!=]/.test(text)) return false;
  const { path } = splitLineSuffix(text);
  if (!path || path === '.' || path === '..') return false;
  // 纯数字 / 纯标点的“路径”没有意义。
  if (!/[a-zA-Z]/.test(path)) return false;
  const base = path.split(/[\\/]/).pop() ?? '';
  if (!base) return false;
  const dot = base.lastIndexOf('.');
  if (dot > 0) return FILE_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
  // 没有扩展名：必须带目录分隔符（`src/bin` 是路径，`Makefile` 不是）。
  return /[\\/]/.test(path);
}

/** 绝对路径：POSIX 根、Windows 盘符根、UNC 路径。 */
export function isAbsolutePath(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\');
}

/**
 * 折叠 `.` / `..`，统一用 `/` 分隔。越界的 `..` 原样返回（交给 daemon 拒绝，不在本地悄悄改路径）。
 */
export function normalizeRelativePath(path: string): string {
  const segments = path.split(/[\\/]+/);
  const out: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (out.length === 0) return path;
      out.pop();
      continue;
    }
    out.push(segment);
  }
  return out.length ? out.join('/') : '.';
}

/**
 * 把点击的路径转成 `readFile(cwd, path)` 需要的请求路径：`cwd` 之下的绝对路径转成相对路径（`/` 分隔），
 * 其余原样返回。Windows 盘符与反斜杠按大小写不敏感比较。
 */
export function toRequestPath(cwd: string, path: string): string {
  const root = cwd.trim().replace(/[\\/]+$/, '');
  if (!isAbsolutePath(path)) return normalizeRelativePath(path);
  if (!root) return path;
  const windows = /^[A-Za-z]:[\\/]/.test(root) || root.includes('\\');
  const base = windows ? root.replace(/\//g, '\\') : root;
  const target = windows ? path.replace(/\//g, '\\') : path.replace(/\\/g, '/');
  const comparableBase = windows ? base.toLowerCase() : base;
  const comparableTarget = windows ? target.toLowerCase() : target;
  const underRoot = windows
    ? comparableTarget.startsWith(`${comparableBase}\\`)
    : comparableTarget.startsWith(`${comparableBase}/`);
  return underRoot ? normalizeRelativePath(target.slice(base.length + 1)) : path;
}
