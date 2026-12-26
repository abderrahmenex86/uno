export const DEFAULT_SERVER_URL = 'http://localhost:8787';

const SCHEME_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//;

function lowerCaseScheme(url: string): string {
  return url.replace(
    SCHEME_PATTERN,
    (_match, scheme: string) => `${scheme.toLowerCase()}://`,
  );
}

export function resolveServerUrl(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? '';
  if (trimmed === '') {
    return DEFAULT_SERVER_URL;
  }
  return lowerCaseScheme(trimmed.replace(/\/+$/, ''));
}

export function getServerUrl(): string {
  return resolveServerUrl(process.env.EXPO_PUBLIC_SERVER_URL);
}

export function roomSocketUrl(serverUrl: string, code: string): string {
  const base = resolveServerUrl(serverUrl).replace(/^http/, 'ws');
  return `${base}/api/rooms/${code}/ws`;
}
