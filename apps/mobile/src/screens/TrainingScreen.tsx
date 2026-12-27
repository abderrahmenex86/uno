import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';

import { ToastHost } from '@/components/ToastHost';
import { GameScreen } from '@/screens/GameScreen';
import { useProfile } from '@/store/profile';
import { createTrainingStore } from '@/training/trainingStore';

export function TrainingScreen() {
  const router = useRouter();
  const name = useProfile((state) => state.name) || 'Player';
  const [store] = useState(() => createTrainingStore(name));
  const view = useStore(store, (state) => state.view);
  const terminal = useStore(store, (state) => state.terminal);

  useEffect(() => {
    return () => {
      store.getState().reset();
    };
  }, [store]);

  useEffect(() => {
    if (terminal === null) {
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [terminal, router]);

  if (view === null || terminal !== null) {
    return null;
  }

  return (
    <View style={{ flex: 1 }}>
      <GameScreen store={store} training />
      <ToastHost store={store} />
    </View>
  );
}
