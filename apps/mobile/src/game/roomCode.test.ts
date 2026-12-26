import { getRandomBytes } from 'expo-crypto';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  isValidRoomCode,
} from '@uno/protocol';

import { generateRoomCode, newRoomCode } from '@/game/roomCode';

jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn((count: number) => new Uint8Array(count).fill(0)),
}));

const getRandomBytesMock = getRandomBytes as jest.MockedFunction<
  typeof getRandomBytes
>;

describe('generateRoomCode', () => {
  it('maps zero bytes to AAAAAA', () => {
    expect(generateRoomCode(() => new Uint8Array(16).fill(0))).toBe('AAAAAA');
  });

  it('maps the highest accepted byte (247) to 9', () => {
    expect(ROOM_CODE_ALPHABET[247 % ROOM_CODE_ALPHABET.length]).toBe('9');
    expect(generateRoomCode(() => new Uint8Array(16).fill(247))).toBe(
      '999999',
    );
  });

  it('skips rejected bytes (>= 248) and draws the next chunk', () => {
    const chunks = [
      new Uint8Array(16).fill(248),
      new Uint8Array(16).fill(1),
    ];
    const randomBytes = jest.fn((count: number) => {
      expect(count).toBe(16);
      return chunks.shift() ?? new Uint8Array(count).fill(1);
    });

    expect(generateRoomCode(randomBytes)).toBe('BBBBBB');
    expect(randomBytes).toHaveBeenCalledTimes(2);
  });

  it('skips rejected bytes inside a chunk without dropping accepted ones', () => {
    const bytes = new Uint8Array(16);
    bytes[0] = 0;
    bytes[1] = 248;
    bytes[2] = 1;
    bytes[3] = 249;
    bytes[4] = 2;
    bytes[5] = 3;
    bytes[6] = 4;
    bytes[7] = 5;

    expect(generateRoomCode(() => bytes)).toBe('ABCDEF');
  });

  it('always produces a valid 6-character code from the alphabet', () => {
    let next = 0;
    const randomBytes = (count: number) => {
      const bytes = new Uint8Array(count);
      for (let i = 0; i < count; i += 1) {
        bytes[i] = next % 256;
        next += 1;
      }
      return bytes;
    };

    for (let i = 0; i < 25; i += 1) {
      const code = generateRoomCode(randomBytes);
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      expect(isValidRoomCode(code)).toBe(true);
      for (const char of code) {
        expect(ROOM_CODE_ALPHABET).toContain(char);
      }
    }
  });
});

describe('newRoomCode', () => {
  beforeEach(() => {
    getRandomBytesMock.mockClear();
  });

  it('uses expo-crypto random bytes and returns a valid code', () => {
    expect(newRoomCode()).toBe('AAAAAA');
    expect(getRandomBytesMock).toHaveBeenCalledWith(16);

    getRandomBytesMock.mockReturnValueOnce(new Uint8Array(16).fill(1));
    const code = newRoomCode();
    expect(code).toBe('BBBBBB');
    expect(isValidRoomCode(code)).toBe(true);
  });
});
