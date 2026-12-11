import { Directory, File, Paths } from 'expo-file-system';

const IMAGE_DIR = 'images';

function imageDirectory(): Directory | null {
  try {
    if (!Paths?.document) return null;
    return new Directory(Paths.document, IMAGE_DIR);
  } catch {
    return null;
  }
}

function safeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function extensionFor(mimeType?: string, fileName?: string): string {
  const fromName = fileName?.match(/\.([a-zA-Z0-9]{1,6})$/)?.[1]?.toLowerCase();
  if (fromName) return `.${fromName}`;
  switch (mimeType?.toLowerCase()) {
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'image/gif':
      return '.gif';
    case 'image/heic':
    case 'image/heif':
      return '.heic';
    default:
      return '.jpg';
  }
}

function targetFile(imageId: string, mimeType?: string, fileName?: string): File | null {
  const dir = imageDirectory();
  if (!dir) return null;
  try {
    return new File(dir, `${safeId(imageId)}${extensionFor(mimeType, fileName)}`);
  } catch {
    return null;
  }
}

export function findCachedImageUri(imageId: string, mimeType?: string, fileName?: string): string | null {
  try {
    const file = targetFile(imageId, mimeType, fileName);
    return file?.exists ? file.uri : null;
  } catch {
    return null;
  }
}

export async function saveCachedImageBytes(
  imageId: string,
  bytes: Uint8Array,
  mimeType?: string,
  fileName?: string,
): Promise<string | null> {
  try {
    const dir = imageDirectory();
    const file = targetFile(imageId, mimeType, fileName);
    if (!dir || !file) return null;
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    if (!file.exists) file.create({ intermediates: true, overwrite: true });
    await file.write(bytes);
    return file.uri;
  } catch {
    return null;
  }
}

export async function persistLocalImageUri(
  imageId: string,
  sourceUri: string,
  mimeType?: string,
  fileName?: string,
): Promise<string | null> {
  try {
    const dir = imageDirectory();
    const target = targetFile(imageId, mimeType, fileName);
    if (!dir || !target) return null;
    if (target.exists) return target.uri;
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const source = new File(sourceUri);
    try {
      await source.copy(target);
      return target.uri;
    } catch {
      // Android SAF content:// URIs may fail direct copy in some OEM providers; fall back to byte write.
      const bytes = await source.bytes();
      if (!target.exists) target.create({ intermediates: true, overwrite: true });
      await target.write(bytes);
      return target.uri;
    }
  } catch {
    return null;
  }
}
