export function playerAfter(
  players: readonly { id: string }[],
  fromId: string,
  direction: 1 | -1,
  steps = 1,
): string {
  const current = players.findIndex((player) => player.id === fromId);
  if (current === -1) {
    throw new Error(`Unknown player: ${fromId}`);
  }

  const count = players.length;
  const next = (((current + direction * steps) % count) + count) % count;
  return players[next].id;
}
