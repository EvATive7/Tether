export function isDeviceLocalUri(uri: string | null | undefined): uri is string {
  return typeof uri === 'string' && (uri.startsWith('file:///') || uri.startsWith('content://'));
}
