export const DEFAULT_SERVER_URL = 'http://localhost:8787';

export function resolveServerUrl(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? '';
  if (trimmed === '') {
    return DEFAULT_SERVER_URL;
  }
  return trimmed.replace(/\/+$/, '');
}

export function getServerUrl(): string {
  return resolveServerUrl(process.env.EXPO_PUBLIC_SERVER_URL);
}

export function roomSocketUrl(serverUrl: string, code: string): string {
  const base = resolveServerUrl(serverUrl).replace(/^http/i, 'ws');
  return `${base}/api/rooms/${code}/ws`;
}
