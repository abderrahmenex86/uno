import AsyncStorage from '@react-native-async-storage/async-storage';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import type { RoomView } from '@uno/protocol';

import { ChallengeRevealModal } from '@/components/sheets/ChallengeRevealModal';
import { MatchResultSheet } from '@/components/sheets/MatchResultSheet';
import { MenuSheet } from '@/components/sheets/MenuSheet';
import type { ResultRow, ResultSummary } from '@/game/results';
import { OFFICIAL_RULES, rulesInPlay } from '@/game/rules';
import { SOUND_MUTED_STORAGE_KEY } from '@/storage/sound';
import type { ChallengeReveal } from '@/store/session';
import { useSoundStore } from '@/store/sound';

function styleOf(testID: string): ViewStyle {
  const node = screen.getByTestId(testID);
  return (
    StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ??
    ({} as ViewStyle)
  );
}

const red2 = {
  id: 'red2',
  kind: 'number' as const,
  color: 'red' as const,
  value: 2,
};
const red5 = {
  id: 'red5',
  kind: 'number' as const,
  color: 'red' as const,
  value: 5,
};
const wild = {
  id: 'wild1',
  kind: 'wild' as const,
  color: null,
  value: null,
};

function makePlayer(
  id: string,
  name: string,
  overrides: Partial<RoomView['players'][number]> = {},
): RoomView['players'][number] {
  return {
    id,
    name,
    isHost: false,
    online: true,
    cardCount: 0,
    score: 0,
    ...overrides,
  };
}

function makeView(overrides: Partial<RoomView> = {}): RoomView {
  const players = overrides.players ?? [
    makePlayer('p1', 'Aya', { isHost: true }),
    makePlayer('p2', 'Yacine'),
  ];
  const youId = overrides.you?.id ?? 'p1';
  const youPlayer =
    players.find((player) => player.id === youId) ?? players[0];
  const host = players.find((player) => player.isHost) ?? players[0];
  if (youPlayer === undefined || host === undefined) {
    throw new Error('makeView requires at least one player');
  }
  return {
    code: 'K7M2QX',
    phase: 'playing',
    hostId: host.id,
    settings: { ...OFFICIAL_RULES },
    players,
    you: {
      id: youPlayer.id,
      name: youPlayer.name,
      isHost: youPlayer.isHost,
    },
    game: null,
    offlineWaitInMs: null,
    ...overrides,
  };
}

function makeSummary(overrides: Partial<ResultSummary> = {}): ResultSummary {
  const rows: ResultRow[] = [
    {
      playerId: 'p1',
      name: 'Aya',
      isWinner: true,
      remainingCards: [],
      handPoints: 0,
      totalScore: 55,
    },
    {
      playerId: 'p2',
      name: 'Yacine',
      isWinner: false,
      remainingCards: [red5, wild],
      handPoints: 55,
      totalScore: 0,
    },
  ];
  return {
    winnerId: 'p1',
    winnerName: 'Aya',
    roundPoints: 55,
    rows,
    ...overrides,
  };
}

describe('ChallengeRevealModal', () => {
  it('renders nothing when there is no reveal', async () => {
    const { toJSON } = await render(
      <ChallengeRevealModal
        reveal={null}
        sourceName="Aya"
        onClose={() => {}}
      />,
    );

    expect(toJSON()).toBeNull();
    expect(screen.queryByText('Challenge!')).toBeNull();
  });

  it('shows a guilty verdict without exposing opponent cards even with a legacy payload and closes on Continue', async () => {
    const onClose = jest.fn();
    const reveal = {
      challengerId: 'p1',
      sourceId: 'p2',
      guilty: true,
      drawn: 4,
      revealedHand: [red2, wild],
    } as unknown as ChallengeReveal;
    await render(
      <ChallengeRevealModal
        reveal={reveal}
        sourceName="Aya"
        onClose={onClose}
      />,
    );

    expect(screen.getByText('Challenge!')).toBeOnTheScreen();
    expect(screen.getByText('Guilty — Aya draws 4')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Red 2')).toBeNull();
    expect(screen.queryByLabelText('Wild')).toBeNull();
    expect(screen.queryByTestId('reveal-card-red2')).toBeNull();
    expect(screen.queryByTestId('reveal-card-wild1')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows an innocent verdict without exposing opponent cards', async () => {
    const onClose = jest.fn();
    const reveal: ChallengeReveal = {
      challengerId: 'p1',
      sourceId: 'p2',
      guilty: false,
      drawn: 6,
    };
    await render(
      <ChallengeRevealModal
        reveal={reveal}
        sourceName="Aya"
        onClose={onClose}
      />,
    );

    expect(screen.getByText('Innocent — you draw 6')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Red 2')).toBeNull();
    expect(screen.queryByTestId('reveal-card-red2')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('MatchResultSheet', () => {
  it('shows single-round headline and awarded points per row', async () => {
    const summary = makeSummary({
      roundPoints: 55,
      rows: [
        {
          playerId: 'p1',
          name: 'Aya',
          isWinner: true,
          remainingCards: [],
          handPoints: 0,
          totalScore: 55,
        },
        {
          playerId: 'p2',
          name: 'Yacine',
          isWinner: false,
          remainingCards: [red5, wild],
          handPoints: 55,
          totalScore: 0,
        },
      ],
    });

    await render(
      <MatchResultSheet
        summary={summary}
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(screen.getByText('Aya wins!')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('match-row-p1')).getByText('55 pts'),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('match-row-p2')).getByText('0 pts'),
    ).toBeOnTheScreen();
    expect(screen.getAllByText('55 pts')).toHaveLength(1);
    expect(screen.queryByText('Aya wins the match!')).toBeNull();
    expect(screen.queryByText('First to 500')).toBeNull();
  });

  it('calls onRematch and shows Back to lobby for every online player', async () => {
    const onRematch = jest.fn();
    const onBackToLobby = jest.fn();
    await render(
      <MatchResultSheet
        summary={makeSummary()}
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={onRematch}
        onBackToLobby={onBackToLobby}
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Rematch' }));
    expect(onRematch).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Back to lobby' }));
    expect(onBackToLobby).toHaveBeenCalledTimes(1);
  });

  it('disables Rematch and Back to lobby while disconnected', async () => {
    await render(
      <MatchResultSheet
        summary={makeSummary()}
        disabled
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'Rematch' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back to lobby' })).toBeDisabled();
  });

  it('shows the training note and hides Back to lobby on the result sheet', async () => {
    await render(
      <MatchResultSheet
        summary={makeSummary()}
        training
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(
      screen.getByText('Training match — no points are earned.'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Rematch' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Menu' })).toBeOnTheScreen();
  });

  it('opens the menu, requests leave on Modal requestClose, and shows a reconnect banner', async () => {
    const onMenu = jest.fn();
    const onRequestLeave = jest.fn();
    await render(
      <MatchResultSheet
        summary={makeSummary()}
        reconnectText="Still reconnecting… retrying"
        onMenu={onMenu}
        onRequestLeave={onRequestLeave}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(screen.getByText('Still reconnecting… retrying')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    expect(onMenu).toHaveBeenCalledTimes(1);

    await fireEvent(screen.getByTestId('match-result-modal'), 'requestClose');
    expect(onRequestLeave).toHaveBeenCalledTimes(1);
  });

  it('opens the emote sheet from the result sheet, sends and closes on success, and stays open on failure', async () => {
    const onSendEmote = jest.fn(() => true);
    const rendered = await render(
      <MatchResultSheet
        summary={makeSummary()}
        onSendEmote={onSendEmote}
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    const button = screen.getByTestId('result-emote-button');
    expect(button).toBe(screen.getByRole('button', { name: 'Emotes' }));
    expect(button).toBeEnabled();

    await fireEvent.press(button);
    expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Emote' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('emote-laugh'));
    expect(onSendEmote).toHaveBeenCalledTimes(1);
    expect(onSendEmote).toHaveBeenCalledWith('laugh');
    expect(screen.queryByTestId('emote-modal')).toBeNull();
    await rendered.unmount();

    const failingSend = jest.fn(() => false);
    await render(
      <MatchResultSheet
        summary={makeSummary()}
        onSendEmote={failingSend}
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );
    await fireEvent.press(screen.getByTestId('result-emote-button'));
    await fireEvent.press(screen.getByTestId('emote-cry'));
    expect(failingSend).toHaveBeenCalledWith('cry');
    expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('emote-modal')).toBeNull();

    // Without an onSendEmote handler, picking an emote is a safe no-op.
    await fireEvent.press(screen.getByTestId('result-emote-button'));
    await fireEvent.press(screen.getByTestId('emote-clap'));
    expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();
  });

  it('renders the latest active emote bubble in each matching result row', async () => {
    await render(
      <MatchResultSheet
        summary={makeSummary()}
        emotes={[
          { id: 1, playerId: 'p2', emoteId: 'laugh' },
          { id: 2, playerId: 'p2', emoteId: 'cry' },
          { id: 3, playerId: 'p1', emoteId: 'clap' },
        ]}
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(
      within(screen.getByTestId('match-row-p2')).getByTestId(
        'emote-bubble-p2',
      ),
    ).toBe(screen.getByLabelText('Yacine: Cry'));
    expect(
      within(screen.getByTestId('match-row-p1')).getByTestId(
        'emote-bubble-p1',
      ),
    ).toBe(screen.getByLabelText('Aya: Clap'));
    expect(screen.queryByText('😂')).toBeNull();
    expect(screen.getByText('😭')).toBeOnTheScreen();
  });

  it('disables the result emote button while disconnected and blocks opening the sheet', async () => {
    await render(
      <MatchResultSheet
        summary={makeSummary()}
        disabled
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    const button = screen.getByRole('button', { name: 'Emotes' });
    expect(button).toBeDisabled();
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button);
    expect(screen.queryByTestId('emote-modal')).toBeNull();
  });

  it('hides result emote controls and bubbles in training', async () => {
    await render(
      <MatchResultSheet
        summary={makeSummary()}
        training
        emotes={[{ id: 1, playerId: 'p2', emoteId: 'laugh' }]}
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(screen.queryByTestId('result-emote-button')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Emotes' })).toBeNull();
    expect(screen.queryByTestId('emote-bubble-p2')).toBeNull();
  });
});

describe('MenuSheet', () => {
  it('renders nothing when hidden', async () => {
    const { toJSON } = await render(
      <MenuSheet
        visible={false}
        view={makeView()}
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    expect(toJSON()).toBeNull();
  });

  it('shows the room code, copy action and toggle rules in play for everyone', async () => {
    const onCopyCode = jest.fn();
    const settings = {
      ...OFFICIAL_RULES,
      stackDraw2: true,
      sevenZero: true,
      matchMode: 'to500' as const,
    };
    const view = makeView({
      settings,
      you: { id: 'p2', name: 'Yacine', isHost: false },
      players: [
        makePlayer('p1', 'Aya', { isHost: true }),
        makePlayer('p2', 'Yacine', { online: false }),
      ],
    });
    await render(
      <MenuSheet
        visible
        view={view}
        onCopyCode={onCopyCode}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    expect(screen.getByText('K7M2QX')).toBeOnTheScreen();
    expect(screen.getByText('Rules in play')).toBeOnTheScreen();
    for (const line of rulesInPlay(settings)) {
      expect(screen.getByText(line)).toBeOnTheScreen();
    }
    expect(rulesInPlay(settings)).toEqual([
      'Stack +2 on +2',
      'Wild Draw Four challenge',
      'Call UNO',
    ]);
    expect(screen.queryByText('First to 500')).toBeNull();
    expect(screen.queryByText('Single round')).toBeNull();
    expect(screen.queryByText('7-0')).toBeNull();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Copy room code K7M2QX' }),
    );
    expect(onCopyCode).toHaveBeenCalledTimes(1);
  });

  it('shows Back to lobby to non-hosts at matchOver without host extras', async () => {
    const onBackToLobby = jest.fn();
    const view = makeView({
      phase: 'matchOver',
      you: { id: 'p2', name: 'Yacine', isHost: false },
      players: [
        makePlayer('p1', 'Aya', { isHost: true }),
        makePlayer('p2', 'Yacine', { online: false }),
      ],
    });
    await render(
      <MenuSheet
        visible
        view={view}
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={onBackToLobby}
        onForfeit={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'Leave room' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Remove Aya' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Forfeit' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to lobby' }));
    expect(onBackToLobby).toHaveBeenCalledTimes(1);
  });

  it('shows host extras at matchOver and fires every callback', async () => {
    const onCopyCode = jest.fn();
    const onRemovePlayer = jest.fn();
    const onBackToLobby = jest.fn();
    const onForfeit = jest.fn();
    const onLeave = jest.fn();
    const onCloseRoom = jest.fn();
    const onDismiss = jest.fn();
    const view = makeView({
      phase: 'matchOver',
      players: [
        makePlayer('p1', 'Aya', { isHost: true }),
        makePlayer('p2', 'Yacine', { online: false }),
        makePlayer('p3', 'Sam', { online: true }),
      ],
    });
    await render(
      <MenuSheet
        visible
        view={view}
        onCopyCode={onCopyCode}
        onRemovePlayer={onRemovePlayer}
        onBackToLobby={onBackToLobby}
        onForfeit={onForfeit}
        onLeave={onLeave}
        onCloseRoom={onCloseRoom}
        onDismiss={onDismiss}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    await fireEvent.press(
      screen.getByRole('button', { name: 'Remove Yacine' }),
    );
    expect(onRemovePlayer).toHaveBeenCalledWith('p2');
    expect(screen.queryByRole('button', { name: 'Remove Aya' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Sam' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Forfeit' })).toBeNull();
    expect(onForfeit).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Back to lobby' }));
    expect(onBackToLobby).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Close room' }));
    expect(onCloseRoom).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Leave room' }));
    expect(onLeave).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('shows Forfeit while playing online, calls onForfeit, and hides back to lobby', async () => {
    const onForfeit = jest.fn();
    await render(
      <MenuSheet
        visible
        view={makeView({ phase: 'playing' })}
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={onForfeit}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
    const forfeit = screen.getByRole('button', { name: 'Forfeit' });
    expect(forfeit).toBeOnTheScreen();
    await fireEvent.press(forfeit);
    expect(onForfeit).toHaveBeenCalledTimes(1);
  });

  it('disables Forfeit while disconnected', async () => {
    const onForfeit = jest.fn();
    await render(
      <MenuSheet
        visible
        view={makeView({ phase: 'playing' })}
        disabled
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={onForfeit}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    const forfeit = screen.getByRole('button', { name: 'Forfeit' });
    expect(forfeit).toBeDisabled();
    await fireEvent.press(forfeit);
    expect(onForfeit).not.toHaveBeenCalled();
  });

  it('hides Forfeit at roundOver and matchOver', async () => {
    for (const phase of ['roundOver', 'matchOver'] as const) {
      const view = await render(
        <MenuSheet
          visible
          view={makeView({ phase })}
          onCopyCode={() => {}}
          onRemovePlayer={() => {}}
          onBackToLobby={() => {}}
          onForfeit={() => {}}
          onLeave={() => {}}
          onCloseRoom={() => {}}
          onDismiss={() => {}}
          seerCount={0}
          onUseSeer={() => {}}
        />,
      );
      expect(screen.queryByRole('button', { name: 'Forfeit' })).toBeNull();
      await view.unmount();
    }
  });

  it('shows Back to lobby only at matchOver for the host', async () => {
    const roundOver = await render(
      <MenuSheet
        visible
        view={makeView({ phase: 'roundOver' })}
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close room' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Leave room' })).toBeOnTheScreen();
    await roundOver.unmount();

    await render(
      <MenuSheet
        visible
        view={makeView({ phase: 'matchOver' })}
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Back to lobby' })).toBeOnTheScreen();
  });

  it('hides online-only menu controls and shows Leave training in training mode', async () => {
    const onLeave = jest.fn();
    const view = makeView({
      phase: 'matchOver',
      players: [
        makePlayer('p1', 'Aya', { isHost: true }),
        makePlayer('p2', 'Yacine', { online: false }),
      ],
    });
    await render(
      <MenuSheet
        visible
        view={view}
        training
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={() => {}}
        onLeave={onLeave}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    expect(screen.queryByText('K7M2QX')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Copy room code K7M2QX' }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Yacine' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Forfeit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Leave room' })).toBeNull();
    expect(screen.getByText('Rules in play')).toBeOnTheScreen();
    expect(screen.getByText('Appearance')).toBeOnTheScreen();
    const leaveButton = screen.getByRole('button', { name: 'Leave training' });
    expect(leaveButton).toBeOnTheScreen();
    await fireEvent.press(leaveButton);
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('hides Forfeit in training while playing', async () => {
    await render(
      <MenuSheet
        visible
        view={makeView({ phase: 'playing' })}
        training
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Forfeit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
  });

  it('shows Forfeit but hides Back to lobby during play and Remove rows for online players', async () => {
    const view = makeView({ phase: 'playing' });
    await render(
      <MenuSheet
        visible
        view={view}
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Forfeit' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Remove Yacine' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close room' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Leave room' })).toBeOnTheScreen();
  });

  it('renders SoundToggle in Appearance for online and training menus and persists mute', async () => {
    await AsyncStorage.clear();
    useSoundStore.setState({ muted: false, hydrated: false });
    const online = await render(
      <MenuSheet
        visible
        view={makeView()}
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );

    expect(screen.getByText('Appearance')).toBeOnTheScreen();
    expect(screen.getByTestId('sound-toggle')).toBeOnTheScreen();
    expect(screen.getByText('Sound')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Sound on' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Sound off' }));
    await act(async () => {});
    expect(useSoundStore.getState().muted).toBe(true);
    expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBe('1');
    await online.unmount();

    await render(
      <MenuSheet
        visible
        view={makeView()}
        training
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onForfeit={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
        seerCount={0}
        onUseSeer={() => {}}
      />,
    );
    expect(screen.getByText('Appearance')).toBeOnTheScreen();
    expect(screen.getByTestId('sound-toggle')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Sound off' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Sound on' }));
    await act(async () => {});
    expect(useSoundStore.getState().muted).toBe(false);
    expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBe('0');
    useSoundStore.setState({ muted: false, hydrated: false });
  });
});
