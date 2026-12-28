import type { ClosedReason, ErrorCode } from '@uno/protocol';

export function joinErrorCopy(code: ErrorCode): string {
  switch (code) {
    case 'room_not_found':
      return 'Room not found';
    case 'room_full':
      return 'That room is full';
    case 'game_in_progress':
      return 'That room is already playing';
    case 'invalid_name':
      return 'Enter a name (1–16 characters)';
    case 'bad_token':
      return 'That seat is no longer available';
    case 'room_exists':
      return 'Room code taken';
    default:
      return 'Could not join that room';
  }
}

export function closedReasonCopy(reason: ClosedReason): string | null {
  switch (reason) {
    case 'left':
      return null;
    case 'removed':
      return 'You were removed from the room';
    case 'host_closed':
      return 'This room has ended';
    case 'expired':
      return 'This room has ended';
    case 'replaced':
      return 'You joined from another device';
    case 'forfeited':
      return 'You forfeited the match';
  }
}
