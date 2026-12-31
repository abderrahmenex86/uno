import type { EmoteId } from '@uno/protocol';

export interface EmoteCatalogEntry {
  id: EmoteId;
  glyph: string;
  label: string;
}

export const EMOTE_CATALOG: readonly EmoteCatalogEntry[] = [
  { id: 'laugh', glyph: '😂', label: 'Laugh' },
  { id: 'cry', glyph: '😭', label: 'Cry' },
  { id: 'angry', glyph: '😡', label: 'Angry' },
  { id: 'cool', glyph: '😎', label: 'Cool' },
  { id: 'clap', glyph: '👏', label: 'Clap' },
  { id: 'handshake', glyph: '🤝', label: 'Handshake' },
  { id: 'gg', glyph: 'GG', label: 'GG' },
  { id: 'oops', glyph: 'Oops', label: 'Oops' },
  { id: 'middle_finger', glyph: '🖕', label: 'Middle finger' },
];

export const EMOTE_VISIBLE_MS = 2_500;

export function emoteById(id: EmoteId): EmoteCatalogEntry {
  const entry = EMOTE_CATALOG.find((candidate) => candidate.id === id);
  if (entry === undefined) {
    throw new Error(`Unknown emote id: ${id}`);
  }
  return entry;
}
