import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { RoomView } from '@uno/protocol';

import { ChallengeRevealModal } from '@/components/sheets/ChallengeRevealModal';
import { MatchResultSheet } from '@/components/sheets/MatchResultSheet';
import { MenuSheet } from '@/components/sheets/MenuSheet';
import { RoundResultSheet } from '@/components/sheets/RoundResultSheet';
import type { ResultRow, ResultSummary } from '@/game/results';
import { OFFICIAL_RULES, rulesInPlay } from '@/game/rules';
import { palette } from '@/theme/tokens';
import type { ChallengeReveal } from '@/store/session';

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
const blueSkip = {
  id: 'blueSkip',
  kind: 'skip' as const,
  color: 'blue' as const,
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
    autoPlayInMs: null,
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
    isSingleRound: true,
    matchWinnerId: null,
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

  it('shows a guilty verdict, labels the revealed cards, highlights non-wilds and closes on Continue', async () => {
    const onClose = jest.fn();
    const reveal: ChallengeReveal = {
      challengerId: 'p1',
      sourceId: 'p2',
      guilty: true,
      drawn: 4,
      revealedHand: [red2, wild],
    };
    await render(
      <ChallengeRevealModal
        reveal={reveal}
        sourceName="Aya"
        onClose={onClose}
      />,
    );

    expect(screen.getByText('Challenge!')).toBeOnTheScreen();
    expect(screen.getByText('Guilty — Aya draws 4')).toBeOnTheScreen();
    expect(screen.getByLabelText('Red 2')).toBeOnTheScreen();
    expect(screen.getByLabelText('Wild')).toBeOnTheScreen();
    expect(styleOf('reveal-card-red2').borderColor).toBe(palette.yellow);
    expect(styleOf('reveal-card-wild1').borderColor).not.toBe(palette.yellow);

    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows an innocent verdict and does not ring cards', async () => {
    const onClose = jest.fn();
    const reveal: ChallengeReveal = {
      challengerId: 'p1',
      sourceId: 'p2',
      guilty: false,
      drawn: 6,
      revealedHand: [red2],
    };
    await render(
      <ChallengeRevealModal
        reveal={reveal}
        sourceName="Aya"
        onClose={onClose}
      />,
    );

    expect(screen.getByText('Innocent — you draw 6')).toBeOnTheScreen();
    expect(screen.getByLabelText('Red 2')).toBeOnTheScreen();
    expect(styleOf('reveal-card-red2').borderColor).not.toBe(palette.yellow);

    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('RoundResultSheet', () => {
  it('shows the winner headline, round points, opponent card values and totals', async () => {
    const summary = makeSummary();
    await render(
      <RoundResultSheet
        summary={summary}
        isHost
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onNextRound={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(screen.getByText('Aya wins the round')).toBeOnTheScreen();
    expect(screen.getByText('+55 points')).toBeOnTheScreen();
    expect(screen.getByText('Yacine')).toBeOnTheScreen();
    expect(screen.getAllByText('5 pts')).toHaveLength(1);
    expect(screen.getAllByText('50 pts')).toHaveLength(1);
    expect(screen.getByText('55 pts')).toBeOnTheScreen();
    expect(screen.getByText('55 total')).toBeOnTheScreen();
    expect(screen.getByText('0 total')).toBeOnTheScreen();
    expect(screen.getByLabelText('Red 5')).toBeOnTheScreen();
    expect(screen.getByLabelText('Wild')).toBeOnTheScreen();
  });

  it('calls onNextRound and host-only onBackToLobby', async () => {
    const onNextRound = jest.fn();
    const onBackToLobby = jest.fn();
    const summary = makeSummary();
    const host = await render(
      <RoundResultSheet
        summary={summary}
        isHost
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onNextRound={onNextRound}
        onBackToLobby={onBackToLobby}
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Next round' }));
    expect(onNextRound).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Back to lobby' }));
    expect(onBackToLobby).toHaveBeenCalledTimes(1);
    await host.unmount();

    await render(
      <RoundResultSheet
        summary={summary}
        isHost={false}
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onNextRound={() => {}}
        onBackToLobby={() => {}}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
  });

  it('opens the menu, requests leave on Modal requestClose, and shows a reconnect banner', async () => {
    const onMenu = jest.fn();
    const onRequestLeave = jest.fn();
    await render(
      <RoundResultSheet
        summary={makeSummary()}
        isHost
        reconnectText="Reconnecting…"
        onMenu={onMenu}
        onRequestLeave={onRequestLeave}
        onNextRound={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(screen.getByText('Reconnecting…')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    expect(onMenu).toHaveBeenCalledTimes(1);

    await fireEvent(screen.getByTestId('round-result-modal'), 'requestClose');
    expect(onRequestLeave).toHaveBeenCalledTimes(1);
  });
});

describe('MatchResultSheet', () => {
  it('shows single-round headline and per-mode column values', async () => {
    const summary = makeSummary({
      isSingleRound: true,
      roundPoints: 55,
      rows: [
        {
          playerId: 'p1',
          name: 'Aya',
          isWinner: true,
          remainingCards: [],
          handPoints: 0,
          totalScore: 900,
        },
        {
          playerId: 'p2',
          name: 'Yacine',
          isWinner: false,
          remainingCards: [blueSkip],
          handPoints: 20,
          totalScore: 400,
        },
      ],
    });

    await render(
      <MatchResultSheet
        summary={summary}
        isHost
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(screen.getByText('Aya wins!')).toBeOnTheScreen();
    expect(screen.getByText('55 pts')).toBeOnTheScreen();
    expect(screen.getByText('20 pts')).toBeOnTheScreen();
    expect(screen.queryByText('900 pts')).toBeNull();
    expect(screen.queryByText('400 pts')).toBeNull();
  });

  it('shows the match headline and total scores for First to 500', async () => {
    const summary = makeSummary({
      isSingleRound: false,
      roundPoints: 55,
      rows: [
        {
          playerId: 'p1',
          name: 'Aya',
          isWinner: true,
          remainingCards: [],
          handPoints: 0,
          totalScore: 510,
        },
        {
          playerId: 'p2',
          name: 'Yacine',
          isWinner: false,
          remainingCards: [red5],
          handPoints: 5,
          totalScore: 120,
        },
      ],
    });

    await render(
      <MatchResultSheet
        summary={summary}
        isHost
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(screen.getByText('Aya wins the match!')).toBeOnTheScreen();
    expect(screen.getByText('510 pts')).toBeOnTheScreen();
    expect(screen.getByText('120 pts')).toBeOnTheScreen();
    expect(screen.queryByText('55 pts')).toBeNull();
    expect(screen.queryByText('5 pts')).toBeNull();
  });

  it('calls onRematch and hides host-only Back to lobby for non-hosts', async () => {
    const onRematch = jest.fn();
    const onBackToLobby = jest.fn();
    const summary = makeSummary();
    const host = await render(
      <MatchResultSheet
        summary={summary}
        isHost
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
    await host.unmount();

    await render(
      <MatchResultSheet
        summary={summary}
        isHost={false}
        onMenu={() => {}}
        onRequestLeave={() => {}}
        onRematch={() => {}}
        onBackToLobby={() => {}}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
  });

  it('opens the menu, requests leave on Modal requestClose, and shows a reconnect banner', async () => {
    const onMenu = jest.fn();
    const onRequestLeave = jest.fn();
    await render(
      <MatchResultSheet
        summary={makeSummary()}
        isHost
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
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(toJSON()).toBeNull();
  });

  it('shows the room code, copy action and rules in play for everyone', async () => {
    const onCopyCode = jest.fn();
    const settings = { ...OFFICIAL_RULES, sevenZero: true, matchMode: 'to500' as const };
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
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(screen.getByText('K7M2QX')).toBeOnTheScreen();
    expect(screen.getByText('Rules in play')).toBeOnTheScreen();
    for (const line of rulesInPlay(settings)) {
      expect(screen.getByText(line)).toBeOnTheScreen();
    }
    expect(screen.getByText('First to 500')).toBeOnTheScreen();
    expect(screen.getByText('7-0')).toBeOnTheScreen();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Copy room code K7M2QX' }),
    );
    expect(onCopyCode).toHaveBeenCalledTimes(1);
  });

  it('shows no host extras to non-hosts, only Leave room and rules', async () => {
    const view = makeView({
      phase: 'roundOver',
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
        onBackToLobby={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'Leave room' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Remove Aya' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
  });

  it('shows host extras and fires every callback', async () => {
    const onCopyCode = jest.fn();
    const onRemovePlayer = jest.fn();
    const onBackToLobby = jest.fn();
    const onLeave = jest.fn();
    const onCloseRoom = jest.fn();
    const onDismiss = jest.fn();
    const view = makeView({
      phase: 'roundOver',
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
        onLeave={onLeave}
        onCloseRoom={onCloseRoom}
        onDismiss={onDismiss}
      />,
    );

    await fireEvent.press(
      screen.getByRole('button', { name: 'Remove Yacine' }),
    );
    expect(onRemovePlayer).toHaveBeenCalledWith('p2');
    expect(screen.queryByRole('button', { name: 'Remove Aya' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Sam' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Back to lobby' }));
    expect(onBackToLobby).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Close room' }));
    expect(onCloseRoom).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Leave room' }));
    expect(onLeave).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('hides Back to lobby during play and Remove rows for online players', async () => {
    const view = makeView({ phase: 'playing' });
    await render(
      <MenuSheet
        visible
        view={view}
        onCopyCode={() => {}}
        onRemovePlayer={() => {}}
        onBackToLobby={() => {}}
        onLeave={() => {}}
        onCloseRoom={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Yacine' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close room' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Leave room' })).toBeOnTheScreen();
  });
});
