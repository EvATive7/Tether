import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

const DOWNLOAD_DIR = 'downloads';

/** Replace invalid filename characters with underscores. */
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

/** Cache bytes under the original filename and return a local file URI. */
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
 * Download to cache and offer the system share sheet for saving or sharing.
 * The share sheet handles the destination without storage permission.
 */
export async function shareFile(name: string, bytes: Uint8Array, mimeType: string): Promise<void> {
  const uri = await writeSharedFile(name, bytes);
  if (!uri) throw new Error('file_write_failed');
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing_unavailable');
  await Sharing.shareAsync(uri, { mimeType: mimeType || 'application/octet-stream', dialogTitle: name });
}
