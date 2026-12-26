import {
  DEFAULT_SERVER_URL,
  getServerUrl,
  resolveServerUrl,
  roomSocketUrl,
} from '@/config';

describe('config', () => {
  it('defaults to the local server URL', () => {
    expect(DEFAULT_SERVER_URL).toBe('http://localhost:8787');
  });

  describe('resolveServerUrl', () => {
    it('falls back to the default for undefined or blank input', () => {
      expect(resolveServerUrl(undefined)).toBe(DEFAULT_SERVER_URL);
      expect(resolveServerUrl('')).toBe(DEFAULT_SERVER_URL);
      expect(resolveServerUrl('  ')).toBe(DEFAULT_SERVER_URL);
    });

    it('trims whitespace and strips trailing slashes', () => {
      expect(resolveServerUrl(' https://uno.example.workers.dev/ ')).toBe(
        'https://uno.example.workers.dev',
      );
      expect(resolveServerUrl('https://uno.example.workers.dev///')).toBe(
        'https://uno.example.workers.dev',
      );
    });

    it('keeps a LAN URL with a port intact', () => {
      expect(resolveServerUrl('http://192.168.1.5:8787')).toBe(
        'http://192.168.1.5:8787',
      );
    });
  });

  describe('roomSocketUrl', () => {
    it('builds a ws URL from http', () => {
      expect(roomSocketUrl(DEFAULT_SERVER_URL, 'ABCDEF')).toBe(
        'ws://localhost:8787/api/rooms/ABCDEF/ws',
      );
    });

    it('lowercases the scheme before converting HTTPS to wss', () => {
      expect(roomSocketUrl('HTTPS://X', 'K7M2QX')).toBe(
        'wss://X/api/rooms/K7M2QX/ws',
      );
      expect(resolveServerUrl('HTTPS://X')).toBe('https://X');
    });

    it('builds a wss URL from https', () => {
      expect(roomSocketUrl('https://x.workers.dev', 'K7M2QX')).toBe(
        'wss://x.workers.dev/api/rooms/K7M2QX/ws',
      );
    });

    it('normalizes a trailing slash on the base URL', () => {
      expect(roomSocketUrl('https://x.workers.dev/', 'K7M2QX')).toBe(
        'wss://x.workers.dev/api/rooms/K7M2QX/ws',
      );
    });
  });

  describe('getServerUrl', () => {
    const original = process.env.EXPO_PUBLIC_SERVER_URL;

    afterEach(() => {
      if (original === undefined) {
        delete process.env.EXPO_PUBLIC_SERVER_URL;
      } else {
        process.env.EXPO_PUBLIC_SERVER_URL = original;
      }
    });

    it('reads EXPO_PUBLIC_SERVER_URL through resolveServerUrl', () => {
      process.env.EXPO_PUBLIC_SERVER_URL = ' https://uno.example.workers.dev/ ';
      expect(getServerUrl()).toBe('https://uno.example.workers.dev');
    });

    it('falls back to the default when the env var is unset', () => {
      delete process.env.EXPO_PUBLIC_SERVER_URL;
      expect(getServerUrl()).toBe(DEFAULT_SERVER_URL);
    });
  });
});
