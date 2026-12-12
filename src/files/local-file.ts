import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

const DOWNLOAD_DIR = 'downloads';

/** 文件名里不能出现的字符换成下划线，避免写出非法路径。 */
function safeName(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 120) : 'file';
}

function downloadDirectory(): Directory | null {
  try {
    if (!Paths?.cache) return null;
    return new Directory(Paths.cache, DOWNLOAD_DIR);
  } catch {
    return null;
  }
}

/** 把字节写到缓存目录（保留原文件名），返回本地 file:// uri。 */
export async function writeSharedFile(name: string, bytes: Uint8Array): Promise<string | null> {
  try {
    const dir = downloadDirectory();
    if (!dir) return null;
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const file = new File(dir, safeName(name));
    file.create({ overwrite: true, intermediates: true });
    await file.write(bytes);
    return file.uri;
  } catch {
    return null;
  }
}

/**
 * 下载 = 写到缓存目录后交给系统分享面板（“保存到文件” / 发给其它 App）。
 * 不申请存储权限：分享面板自己决定落点。
 */
export async function shareFile(name: string, bytes: Uint8Array, mimeType: string): Promise<void> {
  const uri = await writeSharedFile(name, bytes);
  if (!uri) throw new Error('file_write_failed');
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing_unavailable');
  await Sharing.shareAsync(uri, { mimeType: mimeType || 'application/octet-stream', dialogTitle: name });
}
