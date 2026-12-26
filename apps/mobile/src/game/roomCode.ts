import { getRandomBytes } from 'expo-crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@uno/protocol';

const RANDOM_CHUNK_BYTES = 16;
const UNBIASED_BYTE_LIMIT = 256 - (256 % ROOM_CODE_ALPHABET.length);

export function generateRoomCode(
  randomBytes: (count: number) => Uint8Array,
): string {
  let code = '';
  while (code.length < ROOM_CODE_LENGTH) {
    const chunk = randomBytes(RANDOM_CHUNK_BYTES);
    for (const byte of chunk) {
      if (byte >= UNBIASED_BYTE_LIMIT) {
        continue;
      }
      code += ROOM_CODE_ALPHABET.charAt(byte % ROOM_CODE_ALPHABET.length);
      if (code.length === ROOM_CODE_LENGTH) {
        break;
      }
    }
  }
  return code;
}

export function newRoomCode(): string {
  return generateRoomCode((count) => getRandomBytes(count));
}
