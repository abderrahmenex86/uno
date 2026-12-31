import type {
  Action,
  ClientMessage,
  ClosedReason,
  EmoteId,
  ErrorCode,
  PublicEvent,
  RoomView,
  RulesConfig,
  RulesConfigPatch,
  SeerPlayerHand,
  ServerMessage,
  SocialItemId,
} from '@uno/protocol';
import { EMOTE_COOLDOWN_MS, normalizeRoomCode } from '@uno/protocol';
import { create, type StoreApi, type UseBoundStore } from 'zustand';

import { getServerUrl, roomSocketUrl } from '@/config';
import { EMOTE_VISIBLE_MS } from '@/game/emotes';
import { closedReasonCopy, joinErrorCopy } from '@/game/errors';
import { newRoomCode } from '@/game/roomCode';
import {
  RoomSocket,
  type ConnectionStatus,
  type RoomSocketLike,
  type RoomSocketOptions,
} from '@/net/RoomSocket';
import {
  clearRecentRoom as clearPersistedRecentRoom,
  saveRecentRoom as persistRecentRoom,
  type SavedRoom,
} from '@/storage/profile';
import { useProfile } from '@/store/profile';
import { useRulesStore } from '@/store/rules';
import { syncWalletFromView, useWalletStore } from '@/store/wallet';

export type SessionStatus = 'idle' | ConnectionStatus;

export interface Toast {
  id: number;
  message: string;
}

export interface ChallengeReveal {
  challengerId: string;
  sourceId: string;
  guilty: boolean;
  drawn: 4 | 6;
}

export interface ActiveEmote {
  id: number;
  playerId: string;
  emoteId: EmoteId;
}

export interface SessionState {
  code: string | null;
  status: SessionStatus;
  statusSince: number | null;
  synced: boolean;
  joining: boolean;
  seq: number;
  view: RoomView | null;
  events: PublicEvent[];
  eventKey: number;
  toasts: Toast[];
  notice: string | null;
  terminal: ClosedReason | null;
  reveal: ChallengeReveal | null;
  seerReveal: SeerPlayerHand[] | null;
  emotes: ActiveEmote[];
  createRoom(name: string, rules?: RulesConfig): void;
  joinRoom(code: string, name: string): void;
  rejoinRoom(code: string, token: string, name: string): void;
  leaveRoom(): void;
  closeRoom(): void;
  sync(): void;
  updateSettings(patch: RulesConfigPatch): void;
  startGame(): void;
  rematch(): void;
  backToLobby(): void;
  removePlayer(playerId: string): void;
  sendAction(action: Action): void;
  sendEmote(emoteId: EmoteId): boolean;
  useItem(itemId: SocialItemId, targetId: string, prompt: string): boolean;
  respondItem(pendingItemId: string, done: boolean): boolean;
  useSeer(): boolean;
  activateBoost(): boolean;
  forfeit(): boolean;
  reportWallet(points: number, permanentSpecialBoost: boolean): boolean;
  setForeground(foreground: boolean): void;
  toast(message: string): void;
  dismissToast(id: number): void;
  dismissReveal(): void;
  dismissSeerReveal(): void;
  clearNotice(): void;
  reset(): void;
  handleServerMessage(message: ServerMessage): void;
  handleSocketStatus(status: ConnectionStatus): void;
}

export interface SessionDeps {
  createSocket: (options: RoomSocketOptions) => RoomSocketLike;
  generateCode: () => string;
  now: () => number;
  saveRecentRoom: (room: SavedRoom) => Promise<void> | void;
  clearRecentRoom: () => Promise<void> | void;
  walletSync: (view: RoomView) => number;
}

export type SessionStore = UseBoundStore<StoreApi<SessionState>>;

type JoinMode = 'create' | 'join' | 'token' | null;

export const JOIN_TIMEOUT_MS = 10_000;

const MAX_CREATE_RETRIES = 5;

function cleanState() {
  return {
    code: null as string | null,
    status: 'idle' as SessionStatus,
    statusSince: null as number | null,
    synced: false,
    joining: false,
    seq: 0,
    view: null as RoomView | null,
    events: [] as PublicEvent[],
    eventKey: 0,
    toasts: [] as Toast[],
    notice: null as string | null,
    terminal: null as ClosedReason | null,
    reveal: null as ChallengeReveal | null,
    seerReveal: null as SeerPlayerHand[] | null,
    emotes: [] as ActiveEmote[],
  };
}

function isOpenOrIdle(status: SessionStatus): boolean {
  return status === 'open' || status === 'idle';
}

function playerName(view: RoomView, playerId: string): string {
  return (
    view.players.find((player) => player.id === playerId)?.name ?? playerId
  );
}

function ownSeatHasSpecialBoost(view: RoomView): boolean {
  return (
    view.players.find((player) => player.id === view.you.id)?.specialBoost ===
    true
  );
}

function mergeRulesPatch(
  base: RulesConfig,
  patch: RulesConfigPatch,
): RulesConfig {
  return {
    stackDraw2: patch.stackDraw2 ?? base.stackDraw2,
    stackDraw4: patch.stackDraw4 ?? base.stackDraw4,
    stackDraw4OnDraw2: patch.stackDraw4OnDraw2 ?? base.stackDraw4OnDraw2,
    stackDraw2OnDraw4: patch.stackDraw2OnDraw4 ?? base.stackDraw2OnDraw4,
    sevenZero: patch.sevenZero ?? base.sevenZero,
    jumpIn: patch.jumpIn ?? base.jumpIn,
    drawUntilPlayable: patch.drawUntilPlayable ?? base.drawUntilPlayable,
    challengeWild4: patch.challengeWild4 ?? base.challengeWild4,
    callUno: patch.callUno ?? base.callUno,
    matchMode: patch.matchMode ?? base.matchMode,
  };
}

function rulesEqual(first: RulesConfig, second: RulesConfig): boolean {
  return (
    first.stackDraw2 === second.stackDraw2 &&
    first.stackDraw4 === second.stackDraw4 &&
    first.stackDraw4OnDraw2 === second.stackDraw4OnDraw2 &&
    first.stackDraw2OnDraw4 === second.stackDraw2OnDraw4 &&
    first.sevenZero === second.sevenZero &&
    first.jumpIn === second.jumpIn &&
    first.drawUntilPlayable === second.drawUntilPlayable &&
    first.challengeWild4 === second.challengeWild4 &&
    first.callUno === second.callUno &&
    first.matchMode === second.matchMode
  );
}

function defaultCreateSocket(options: RoomSocketOptions): RoomSocketLike {
  return new RoomSocket(options);
}

async function defaultSaveRecentRoom(room: SavedRoom): Promise<void> {
  useProfile.setState({ recent: room });
  await persistRecentRoom(room);
}

async function defaultClearRecentRoom(): Promise<void> {
  useProfile.setState({ recent: null });
  await clearPersistedRecentRoom();
}

export function createSessionStore(
  overrides: Partial<SessionDeps> = {},
): SessionStore {
  const deps: SessionDeps = {
    createSocket: overrides.createSocket ?? defaultCreateSocket,
    generateCode: overrides.generateCode ?? newRoomCode,
    now: overrides.now ?? Date.now,
    saveRecentRoom: overrides.saveRecentRoom ?? defaultSaveRecentRoom,
    clearRecentRoom: overrides.clearRecentRoom ?? defaultClearRecentRoom,
    walletSync: overrides.walletSync ?? syncWalletFromView,
  };

  return create<SessionState>()((set, get) => {
    let socket: RoomSocketLike | null = null;
    let mode: JoinMode = null;
    let targetCode = '';
    let joinName = '';
    let joinToken: string | null = null;
    let sessionToken: string | null = null;
    let pendingCreateRules: RulesConfig | null = null;
    let createAttempts = 0;
    let toastCounter = 0;
    let joinTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingBoost = false;
    let emoteCounter = 0;
    let emoteReadyAt: number | null = null;
    const emoteTimers = new Map<number, ReturnType<typeof setTimeout>>();

    function nextToast(message: string): Toast {
      toastCounter += 1;
      return { id: toastCounter, message };
    }

    function clearJoinTimer(): void {
      if (joinTimer !== null) {
        clearTimeout(joinTimer);
        joinTimer = null;
      }
    }

    function clearEmoteState(): void {
      for (const timer of emoteTimers.values()) {
        clearTimeout(timer);
      }
      emoteTimers.clear();
      emoteReadyAt = null;
    }

    function clearSocket(): void {
      clearJoinTimer();
      clearEmoteState();
      if (socket === null) {
        return;
      }
      const previous = socket;
      socket = null;
      previous.dispose();
    }

    function armJoinTimer(): void {
      clearJoinTimer();
      joinTimer = setTimeout(() => {
        joinTimer = null;
        if (!get().joining) {
          return;
        }
        clearSocket();
        clearJoinContext();
        set({
          joining: false,
          status: 'closed',
          synced: false,
          code: null,
          seq: 0,
          view: null,
          terminal: null,
          notice: 'Could not reach the server',
          events: [],
          reveal: null,
          seerReveal: null,
          emotes: [],
        });
      }, JOIN_TIMEOUT_MS);
    }

    function clearJoinContext(): void {
      mode = null;
      targetCode = '';
      joinName = '';
      joinToken = null;
      sessionToken = null;
      pendingCreateRules = null;
      createAttempts = 0;
      pendingBoost = false;
    }

    function currentJoinMessage(): ClientMessage {
      const permanentSpecialBoost =
        useWalletStore.getState().permanentSpecialBoost;
      if (sessionToken !== null) {
        return { t: 'join', token: sessionToken, permanentSpecialBoost };
      }
      if (mode === 'create') {
        return {
          t: 'join',
          create: true,
          name: joinName,
          permanentSpecialBoost,
        };
      }
      if (mode === 'token' && joinToken !== null) {
        return { t: 'join', token: joinToken, permanentSpecialBoost };
      }
      return { t: 'join', name: joinName, permanentSpecialBoost };
    }

    function currentWalletFrame(): ClientMessage {
      const wallet = useWalletStore.getState();
      return {
        t: 'wallet',
        points: wallet.points,
        permanentSpecialBoost: wallet.permanentSpecialBoost,
      };
    }

    function openSocket(code: string): void {
      clearSocket();
      let created: RoomSocketLike | null = null;
      const options: RoomSocketOptions = {
        url: roomSocketUrl(getServerUrl(), code),
        getJoinMessage: currentJoinMessage,
        onMessage: (message) => {
          if (created === null || socket !== created) {
            return;
          }
          get().handleServerMessage(message);
        },
        onStatus: (status) => {
          if (created === null || socket !== created) {
            return;
          }
          get().handleSocketStatus(status);
        },
        random: Math.random,
      };
      created = deps.createSocket(options);
      socket = created;
      created.connect();
    }

    function sendCommand(message: ClientMessage): boolean {
      const state = get();
      if (socket === null || state.status !== 'open' || !state.synced) {
        return false;
      }
      return socket.send(message);
    }

    function failJoin(code: ErrorCode): void {
      clearSocket();
      pendingCreateRules = null;
      pendingBoost = false;
      set({
        joining: false,
        status: 'closed',
        synced: false,
        code: null,
        seq: 0,
        view: null,
        terminal: null,
        notice: joinErrorCopy(code),
        events: [],
        reveal: null,
        seerReveal: null,
        emotes: [],
      });
    }

    return {
      ...cleanState(),

      createRoom: (name, rules) => {
        clearSocket();
        clearJoinContext();
        mode = 'create';
        joinName = name;
        pendingCreateRules = rules ?? null;
        const code = deps.generateCode();
        targetCode = code;
        set({
          ...cleanState(),
          code,
          joining: true,
          status: 'connecting',
          statusSince: deps.now(),
        });
        openSocket(code);
        armJoinTimer();
      },

      joinRoom: (rawCode, name) => {
        const normalized = normalizeRoomCode(rawCode);
        clearSocket();
        clearJoinContext();
        if (normalized === null) {
          set({ ...cleanState(), notice: 'Room not found' });
          return;
        }
        mode = 'join';
        joinName = name;
        targetCode = normalized;
        set({
          ...cleanState(),
          code: normalized,
          joining: true,
          status: 'connecting',
          statusSince: deps.now(),
        });
        openSocket(normalized);
        armJoinTimer();
      },

      rejoinRoom: (rawCode, token, name) => {
        const normalized = normalizeRoomCode(rawCode);
        clearSocket();
        clearJoinContext();
        if (normalized === null) {
          set({ ...cleanState(), notice: 'Room not found' });
          return;
        }
        mode = 'token';
        joinToken = token;
        joinName = name;
        targetCode = normalized;
        set({
          ...cleanState(),
          code: normalized,
          joining: true,
          status: 'connecting',
          statusSince: deps.now(),
        });
        openSocket(normalized);
        armJoinTimer();
      },

      leaveRoom: () => {
        const state = get();
        if (socket !== null && state.status === 'open' && state.synced) {
          socket.send({ t: 'leaveRoom' });
        }
        clearSocket();
        clearJoinContext();
        set({
          terminal: 'left',
          view: null,
          code: null,
          seq: 0,
          events: [],
          reveal: null,
          seerReveal: null,
          emotes: [],
          joining: false,
          status: 'closed',
          synced: false,
          notice: null,
        });
      },

      closeRoom: () => {
        sendCommand({ t: 'closeRoom' });
      },

      sync: () => {
        sendCommand({ t: 'sync' });
      },

      updateSettings: (patch) => {
        const view = get().view;
        if (view !== null && view.you.isHost && view.phase === 'lobby') {
          const next = mergeRulesPatch(view.settings, patch);
          try {
            void Promise.resolve(
              useRulesStore.getState().setLastRules(next),
            ).catch(() => undefined);
          } catch {
            // Best effort persistence must not block the settings command.
          }
        }
        sendCommand({ t: 'updateSettings', patch });
      },

      startGame: () => {
        if (!sendCommand(currentWalletFrame())) {
          return;
        }
        sendCommand({ t: 'startGame' });
      },

      rematch: () => {
        if (!sendCommand(currentWalletFrame())) {
          return;
        }
        sendCommand({ t: 'rematch' });
      },

      backToLobby: () => {
        sendCommand({ t: 'backToLobby' });
      },

      removePlayer: (playerId) => {
        sendCommand({ t: 'removePlayer', playerId });
      },

      sendAction: (action) => {
        sendCommand({ t: 'action', action });
      },

      sendEmote: (emoteId) => {
        const now = deps.now();
        if (emoteReadyAt !== null && now < emoteReadyAt) {
          return false;
        }
        if (!sendCommand({ t: 'emote', emoteId })) {
          return false;
        }
        emoteReadyAt = now + EMOTE_COOLDOWN_MS;
        return true;
      },

      useItem: (itemId, targetId, prompt) =>
        sendCommand({ t: 'useItem', itemId, targetId, prompt }),

      respondItem: (pendingItemId, done) =>
        sendCommand({ t: 'respondItem', pendingItemId, done }),

      useSeer: () => sendCommand({ t: 'useSeer' }),

      activateBoost: () => {
        const sent = sendCommand({ t: 'activateBoost' });
        if (sent) {
          pendingBoost = true;
        }
        return sent;
      },

      forfeit: () => sendCommand({ t: 'forfeit' }),

      reportWallet: (points, permanentSpecialBoost) =>
        sendCommand({ t: 'wallet', points, permanentSpecialBoost }),

      setForeground: (foreground) => {
        socket?.setForeground(foreground);
      },

      toast: (message) => {
        set((state) => ({
          toasts: [...state.toasts, nextToast(message)],
        }));
      },

      dismissToast: (id) => {
        set((state) => ({
          toasts: state.toasts.filter((item) => item.id !== id),
        }));
      },

      dismissReveal: () => {
        set({ reveal: null });
      },

      dismissSeerReveal: () => {
        set({ seerReveal: null });
      },

      clearNotice: () => {
        set({ notice: null });
      },

      reset: () => {
        clearSocket();
        clearJoinContext();
        set(cleanState());
      },

      handleServerMessage: (message) => {
        if (message.t === 'joined') {
          clearJoinTimer();
          const previousView = get().view;
          const preserveCooldown =
            previousView !== null &&
            previousView.code === message.view.code &&
            previousView.you.id === message.view.you.id;
          const previousEmoteReadyAt = emoteReadyAt;
          clearEmoteState();
          if (preserveCooldown) {
            emoteReadyAt = previousEmoteReadyAt;
          }
          const activeToken = message.token ?? sessionToken ?? joinToken;
          sessionToken = activeToken;
          joinToken = activeToken;
          createAttempts = 0;
          const createRules = mode === 'create' ? pendingCreateRules : null;
          pendingCreateRules = null;
          if (pendingBoost && ownSeatHasSpecialBoost(message.view)) {
            useWalletStore.getState().consumeItem('boost');
          }
          pendingBoost = false;
          if (activeToken !== null) {
            const savedAt = deps.now();
            void Promise.resolve(
              deps.saveRecentRoom({
                code: message.view.code,
                token: activeToken,
                name: message.view.you.name,
                savedAt,
              }),
            ).catch(() => undefined);
          }
          set((state) => ({
            view: message.view,
            seq: message.seq,
            status: 'open',
            synced: true,
            statusSince: null,
            joining: false,
            terminal: null,
            notice: null,
            reveal: null,
            seerReveal: null,
            emotes: [],
            events: [],
            eventKey: state.eventKey + 1,
          }));
          if (
            createRules !== null &&
            !rulesEqual(createRules, message.view.settings)
          ) {
            sendCommand({ t: 'updateSettings', patch: createRules });
          }
          const penalized = deps.walletSync(message.view);
          if (penalized > 0) {
            get().toast(
              `−${penalized} points — you start the next round with extra cards`,
            );
          }
          return;
        }

        if (message.t === 'state') {
          const eventToasts: Toast[] = [];
          let revealFromEvents: ChallengeReveal | null | undefined;
          for (const event of message.events) {
            if (event.type !== 'challengeResolved') {
              continue;
            }
            if (event.challengerId === message.view.you.id) {
              revealFromEvents = {
                challengerId: event.challengerId,
                sourceId: event.sourceId,
                guilty: event.guilty,
                drawn: event.drawn,
              };
            } else if (event.guilty) {
              const sourceName = playerName(message.view, event.sourceId);
              eventToasts.push(
                nextToast(
                  `Challenge succeeded — ${sourceName} draws ${event.drawn}`,
                ),
              );
            } else {
              const challengerName = playerName(
                message.view,
                event.challengerId,
              );
              eventToasts.push(
                nextToast(
                  `Challenge failed — ${challengerName} draws ${event.drawn}`,
                ),
              );
            }
          }
          if (
            message.events.some(
              (event) =>
                event.type === 'shieldUsed' &&
                event.playerId === message.view.you.id,
            )
          ) {
            useWalletStore.getState().consumeItem('shield');
          }
          if (pendingBoost && ownSeatHasSpecialBoost(message.view)) {
            pendingBoost = false;
            useWalletStore.getState().consumeItem('boost');
          }
          const revealPatch =
            message.view.phase !== 'playing'
              ? { reveal: null, seerReveal: null }
              : revealFromEvents !== undefined
                ? { reveal: revealFromEvents }
                : {};
          set((state) => ({
            seq: message.seq,
            view: message.view,
            events: message.events,
            eventKey: state.eventKey + 1,
            ...revealPatch,
            ...(eventToasts.length > 0
              ? { toasts: [...state.toasts, ...eventToasts] }
              : {}),
          }));
          const penalized = deps.walletSync(message.view);
          if (penalized > 0) {
            get().toast(
              `−${penalized} points — you start the next round with extra cards`,
            );
          }
          return;
        }

        if (message.t === 'error') {
          pendingBoost = false;
          const state = get();
          if (!state.synced) {
            if (state.view === null && state.joining) {
              if (message.code === 'room_exists' && mode === 'create') {
                if (createAttempts < MAX_CREATE_RETRIES) {
                  createAttempts += 1;
                  const nextCode = deps.generateCode();
                  targetCode = nextCode;
                  set({ code: nextCode });
                  openSocket(nextCode);
                  armJoinTimer();
                  return;
                }
                failJoin(message.code);
                return;
              }
              if (message.code === 'bad_token' && mode === 'token') {
                void Promise.resolve(deps.clearRecentRoom()).catch(
                  () => undefined,
                );
                mode = 'join';
                joinToken = null;
                openSocket(targetCode);
                armJoinTimer();
                return;
              }
              failJoin(message.code);
              return;
            }
            if (state.view !== null) {
              clearSocket();
              clearJoinContext();
              if (message.code === 'bad_token') {
                void Promise.resolve(deps.clearRecentRoom()).catch(
                  () => undefined,
                );
                set({
                  terminal: 'removed',
                  notice: closedReasonCopy('removed'),
                  view: null,
                  code: null,
                  seq: 0,
                  events: [],
                  reveal: null,
                  seerReveal: null,
                  emotes: [],
                  joining: false,
                  status: 'closed',
                  synced: false,
                });
                return;
              }
              if (message.code === 'room_not_found') {
                void Promise.resolve(deps.clearRecentRoom()).catch(
                  () => undefined,
                );
                set({
                  terminal: 'expired',
                  notice: closedReasonCopy('expired'),
                  view: null,
                  code: null,
                  seq: 0,
                  events: [],
                  reveal: null,
                  seerReveal: null,
                  emotes: [],
                  joining: false,
                  status: 'closed',
                  synced: false,
                });
                return;
              }
              set({
                terminal: 'expired',
                notice: joinErrorCopy(message.code),
                view: null,
                code: null,
                seq: 0,
                events: [],
                reveal: null,
                seerReveal: null,
                emotes: [],
                joining: false,
                status: 'closed',
                synced: false,
              });
              return;
            }
            return;
          }
          if (state.view !== null) {
            const text = message.message || joinErrorCopy(message.code);
            set((current) => ({
              toasts: [...current.toasts, nextToast(text)],
            }));
          }
          return;
        }

        if (message.t === 'seer') {
          const players: SeerPlayerHand[] = message.players.map((player) => ({
            ...player,
            cards: player.cards.map((card) => ({ ...card })),
          }));
          useWalletStore.getState().consumeItem('seer');
          set({ seerReveal: players });
          return;
        }

        if (message.t === 'emote') {
          const previous = get().emotes.find(
            (emote) => emote.playerId === message.playerId,
          );
          if (previous !== undefined) {
            const previousTimer = emoteTimers.get(previous.id);
            if (previousTimer !== undefined) {
              clearTimeout(previousTimer);
              emoteTimers.delete(previous.id);
            }
          }
          emoteCounter += 1;
          const active: ActiveEmote = {
            id: emoteCounter,
            playerId: message.playerId,
            emoteId: message.emoteId,
          };
          const timer = setTimeout(() => {
            emoteTimers.delete(active.id);
            set((state) => ({
              emotes: state.emotes.filter((emote) => emote.id !== active.id),
            }));
          }, EMOTE_VISIBLE_MS);
          emoteTimers.set(active.id, timer);
          set((state) => ({
            emotes: [
              ...state.emotes.filter(
                (emote) => emote.playerId !== message.playerId,
              ),
              active,
            ],
          }));
          return;
        }

        if (message.t === 'closed') {
          clearSocket();
          clearJoinContext();
          set({
            terminal: message.reason,
            view: null,
            code: null,
            seq: 0,
            events: [],
            reveal: null,
            seerReveal: null,
            emotes: [],
            joining: false,
            status: 'closed',
            synced: false,
            notice: closedReasonCopy(message.reason),
          });
        }
      },

      handleSocketStatus: (status) => {
        const current = get();
        const statusSince = isOpenOrIdle(status)
          ? null
          : (current.statusSince ?? deps.now());
        if (status === 'open') {
          set({ status, statusSince });
          return;
        }
        set({ status, statusSince, synced: false });
      },
    };
  });
}

export const useSession = createSessionStore();
