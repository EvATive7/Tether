/**
 * Pure chat link and path classification independent of React and the store.
 *
 * Only open http, https and mailto externally. Other schemes are copy-only.
 * Route local and relative paths without schemes to the file viewer.
 */

export type LinkKind = 'web' | 'mail' | 'file' | 'blocked';

export type ClassifiedLink = {
  kind: LinkKind;
  /** Trimmed, undecoded href. */
  href: string;
  /** Web or mail host including port, preserving original characters without punycode conversion. */
  host?: string;
  /** Decoded file path without the line suffix. */
  path?: string;
  /** One-based file line number. */
  line?: number;
  /** Rejected scheme in lowercase. */
  scheme?: string;
};

const SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;

/** Exclude Windows drive prefixes from scheme detection. */
function schemeOf(value: string): string | undefined {
  if (/^[A-Za-z]:[\\/]/.test(value)) return undefined;
  return value.match(SCHEME)?.[1]?.toLowerCase();
}

/** Line suffixes include a.ts:42, a.ts:42:7, a.md#L7 and a.ts#L3-L9. */
const LINE_SUFFIXES = [/^(.*?)#L(\d+)(?:-L?\d+)?$/, /^(.*?):(\d+)(?::\d+)?$/];

/** Conservative case-insensitive extension list to avoid matching expressions like a.b. */
const FILE_EXTENSIONS = new Set([
  'bash', 'c', 'cfg', 'conf', 'cpp', 'cs', 'css', 'csv', 'cts', 'env', 'go', 'gradle', 'h', 'hpp',
  'htm', 'html', 'ini', 'java', 'jpeg', 'jpg', 'js', 'json', 'jsx', 'kt', 'kts', 'less', 'lock',
  'log', 'md', 'mdx', 'mjs', 'mts', 'php', 'plist', 'png', 'properties', 'py', 'rb', 'rs', 'scss',
  'sh', 'sql', 'svg', 'swift', 'toml', 'ts', 'tsv', 'tsx', 'txt', 'vue', 'webp', 'xml', 'yaml', 'yml',
  'zip',
]);

/** Keep malformed percent escapes intact. */
function decodePath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Extract the line from path:line:col or return the whole input without a valid suffix.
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
 * Strip scheme, user info, path, query and fragment. Keep port and original characters.
 * For mailto links use the domain after @.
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
  if (scheme === 'file') {
    const match = href.match(/^file:\/\/([^/?#]*)(\/[^?#]*)?(?:\?[^#]*)?(#.*)?$/i);
    const host = match?.[1] ?? '';
    if (!match || (host !== '' && host.toLowerCase() !== 'localhost')) return { kind: 'blocked', href, scheme };
    let filePath = decodePath(`${match[2] ?? ''}${match[3] ?? ''}`);
    if (/^\/[A-Za-z]:\//.test(filePath)) filePath = filePath.slice(1);
    const { path, line } = splitLineSuffix(filePath);
    if (!path) return { kind: 'blocked', href, scheme };
    return { kind: 'file', href, path, ...(line === undefined ? {} : { line }) };
  }
  return { kind: 'blocked', href, scheme };
}

const IMAGE_EXTENSIONS = new Set(['bmp', 'gif', 'jpeg', 'jpg', 'png', 'svg', 'webp']);

/** True for supported local image paths, without allowing other URL schemes. */
export function isLocalImageLink(href: string): boolean {
  const link = classifyLink(href);
  if (link.kind !== 'file' || !link.path) return false;
  const extension = link.path.split(/[\\/]/).pop()?.split('.').pop()?.toLowerCase();
  return !!extension && IMAGE_EXTENSIONS.has(extension);
}

/** True for supported local image paths and remote HTTP(S) image URLs. */
export function isMarkdownImageLink(href: string): boolean {
  if (/^https?:\/\//i.test(href.trim())) return true;
  return isLocalImageLink(href);
}

/** Conservative inline path detection excludes foo(), a.b and npm install. */
export function looksLikeFilePath(raw: string): boolean {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return false;
  // Reject schemes, URLs, command flags and code snippets.
  if (schemeOf(text) !== undefined || text.startsWith('-') || text.startsWith('#') || text.startsWith('@')) return false;
  if (/[()[\]{}<>"'`,;|*?!=]/.test(text)) return false;
  const { path } = splitLineSuffix(text);
  if (!path || path === '.' || path === '..') return false;
  // Reject pure numbers and punctuation.
  if (!/[a-zA-Z]/.test(path)) return false;
  const base = path.split(/[\\/]/).pop() ?? '';
  if (!base) return false;
  const dot = base.lastIndexOf('.');
  if (dot > 0) return FILE_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
  // Require a directory separator without an extension, accepting src/bin but excluding Makefile.
  return /[\\/]/.test(path);
}

/** Absolute POSIX, Windows drive or UNC path. */
export function isAbsolutePath(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\');
}

/**
 * Normalize separators and dot segments. Leave escapes intact for the daemon to reject.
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
 * For readFile(cwd, path), convert absolute paths under cwd to slash-separated relative paths.
 * Keep others intact. Compare Windows paths case-insensitively.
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
