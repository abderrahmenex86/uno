import type { Action } from '@uno/engine';
import { z } from 'zod';
import { EMOTE_IDS, ITEM_PROMPT_MAX_LENGTH, SOCIAL_ITEM_IDS } from './constants';

export const colorSchema = z.enum(['red', 'yellow', 'green', 'blue']);

export const rulesConfigPatchSchema = z
  .object({
    stackDraw2: z.boolean().optional(),
    stackDraw4: z.boolean().optional(),
    stackDraw4OnDraw2: z.boolean().optional(),
    stackDraw2OnDraw4: z.boolean().optional(),
    sevenZero: z.boolean().optional(),
    jumpIn: z.boolean().optional(),
    drawUntilPlayable: z.boolean().optional(),
    challengeWild4: z.boolean().optional(),
    callUno: z.boolean().optional(),
    matchMode: z.enum(['single', 'to500']).optional(),
  })
  .strict();
export type RulesConfigPatch = z.infer<typeof rulesConfigPatchSchema>;

export const engineActionSchema: z.ZodType<Action> = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('playCard'),
      cardId: z.string().min(1),
      chosenColor: colorSchema.optional(),
      swapTargetId: z.string().min(1).optional(),
    })
    .strict(),
  z.object({ type: z.literal('drawCard') }).strict(),
  z.object({ type: z.literal('passTurn') }).strict(),
  z.object({ type: z.literal('callUno') }).strict(),
  z.object({ type: z.literal('catchUno') }).strict(),
  z.object({ type: z.literal('acceptPenalty') }).strict(),
  z.object({ type: z.literal('useShield') }).strict(),
  z.object({ type: z.literal('challengeWild4') }).strict(),
  z.object({ type: z.literal('chooseColor'), color: colorSchema }).strict(),
]);

export const clientMessageSchema = z.discriminatedUnion('t', [
  z
    .object({
      t: z.literal('join'),
      name: z.string().optional(),
      token: z.string().optional(),
      create: z.boolean().optional(),
      permanentSpecialBoost: z.boolean().optional(),
    })
    .strict(),
  z.object({ t: z.literal('hb') }).strict(),
  z.object({ t: z.literal('sync') }).strict(),
  z.object({ t: z.literal('updateSettings'), patch: rulesConfigPatchSchema }).strict(),
  z.object({ t: z.literal('startGame') }).strict(),
  z.object({ t: z.literal('action'), action: engineActionSchema }).strict(),
  z.object({ t: z.literal('startNextRound') }).strict(),
  z.object({ t: z.literal('rematch') }).strict(),
  z.object({ t: z.literal('backToLobby') }).strict(),
  z.object({ t: z.literal('removePlayer'), playerId: z.string().min(1) }).strict(),
  z.object({ t: z.literal('leaveRoom') }).strict(),
  z.object({ t: z.literal('closeRoom') }).strict(),
  z
    .object({
      t: z.literal('useItem'),
      itemId: z.enum(SOCIAL_ITEM_IDS),
      targetId: z.string().min(1),
      prompt: z.string().trim().min(1).max(ITEM_PROMPT_MAX_LENGTH),
    })
    .strict(),
  z.object({ t: z.literal('respondItem'), pendingItemId: z.string().min(1), done: z.boolean() }).strict(),
  z.object({ t: z.literal('useSeer') }).strict(),
  z.object({ t: z.literal('activateBoost') }).strict(),
  z.object({ t: z.literal('forfeit') }).strict(),
  z
    .object({
      t: z.literal('wallet'),
      points: z.number().int().nonnegative(),
      permanentSpecialBoost: z.boolean().optional(),
    })
    .strict(),
  z.object({ t: z.literal('emote'), emoteId: z.enum(EMOTE_IDS) }).strict(),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

export type ParseClientMessageResult =
  | { ok: true; message: ClientMessage }
  | { ok: false; error: string };

export function parseClientMessage(raw: string): ParseClientMessageResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Invalid JSON' };
  }
  const result = clientMessageSchema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    if (!issue) return { ok: false, error: 'Invalid message' };
    const path = issue.path.join('.');
    return { ok: false, error: path ? `${path}: ${issue.message}` : issue.message };
  }
  return { ok: true, message: result.data };
}
