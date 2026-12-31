import { EMOTE_IDS, type EmoteId } from '@uno/protocol';

import {
  EMOTE_CATALOG,
  EMOTE_VISIBLE_MS,
  emoteById,
} from '@/game/emotes';

describe('emote catalog', () => {
  it('lists the nine emotes in exact order with glyphs and labels', () => {
    expect(EMOTE_CATALOG).toEqual([
      { id: 'laugh', glyph: '😂', label: 'Laugh' },
      { id: 'cry', glyph: '😭', label: 'Cry' },
      { id: 'angry', glyph: '😡', label: 'Angry' },
      { id: 'cool', glyph: '😎', label: 'Cool' },
      { id: 'clap', glyph: '👏', label: 'Clap' },
      { id: 'handshake', glyph: '🤝', label: 'Handshake' },
      { id: 'gg', glyph: 'GG', label: 'GG' },
      { id: 'oops', glyph: 'Oops', label: 'Oops' },
      { id: 'middle_finger', glyph: '🖕', label: 'Middle finger' },
    ]);
    expect(EMOTE_CATALOG.map((entry) => entry.id)).toEqual([...EMOTE_IDS]);
  });

  it('keeps the middle finger glyph and accessibility label', () => {
    const middleFinger = EMOTE_CATALOG.find(
      (entry) => entry.id === 'middle_finger',
    );
    expect(middleFinger).toEqual({
      id: 'middle_finger',
      glyph: '🖕',
      label: 'Middle finger',
    });
  });

  it('exposes the 2,500 ms visible duration', () => {
    expect(EMOTE_VISIBLE_MS).toBe(2_500);
  });

  it('returns the matching catalog entry for every known id', () => {
    for (const id of EMOTE_IDS) {
      expect(emoteById(id)).toEqual(
        EMOTE_CATALOG.find((entry) => entry.id === id),
      );
    }
  });

  it('throws for an unknown emote id', () => {
    expect(() => emoteById('unknown' as EmoteId)).toThrow(
      'Unknown emote id: unknown',
    );
  });
});
