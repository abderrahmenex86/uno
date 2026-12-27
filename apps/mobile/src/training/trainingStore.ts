import { createSessionStore, type SessionStore } from '@/store/session';
import {
  TrainingSocket,
  TRAINING_CODE,
} from '@/training/trainingSocket';

export interface TrainingStoreOptions {
  botDelayMs?: number;
  seed?: () => number;
}

export function createTrainingStore(
  name: string,
  options: TrainingStoreOptions = {},
): SessionStore {
  const store = createSessionStore({
    createSocket: (socketOptions) =>
      new TrainingSocket(socketOptions, options),
    generateCode: () => TRAINING_CODE,
    saveRecentRoom: () => {},
    clearRecentRoom: () => {},
    walletSync: () => 0,
  });
  store.getState().createRoom(name);
  return store;
}
