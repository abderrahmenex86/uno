import { closedReasonCopy, joinErrorCopy } from '@/game/errors';

describe('joinErrorCopy', () => {
  it('maps known join errors to exact copy', () => {
    expect(joinErrorCopy('room_not_found')).toBe('Room not found');
    expect(joinErrorCopy('room_full')).toBe('That room is full');
    expect(joinErrorCopy('game_in_progress')).toBe(
      'That room is already playing',
    );
    expect(joinErrorCopy('invalid_name')).toBe(
      'Enter a name (1–16 characters)',
    );
    expect(joinErrorCopy('bad_token')).toBe(
      'That seat is no longer available',
    );
    expect(joinErrorCopy('room_exists')).toBe('Room code taken');
  });

  it('falls back to a generic message for other errors', () => {
    expect(joinErrorCopy('not_host')).toBe('Could not join that room');
    expect(joinErrorCopy('illegal_action')).toBe('Could not join that room');
    expect(joinErrorCopy('bad_message')).toBe('Could not join that room');
    expect(joinErrorCopy('not_joined')).toBe('Could not join that room');
  });
});

describe('closedReasonCopy', () => {
  it('maps every closed reason to exact copy', () => {
    expect(closedReasonCopy('left')).toBeNull();
    expect(closedReasonCopy('removed')).toBe(
      'You were removed from the room',
    );
    expect(closedReasonCopy('host_closed')).toBe('This room has ended');
    expect(closedReasonCopy('expired')).toBe('This room has ended');
    expect(closedReasonCopy('replaced')).toBe(
      'You joined from another device',
    );
    expect(closedReasonCopy('forfeited')).toBe('You forfeited the match');
  });
});
