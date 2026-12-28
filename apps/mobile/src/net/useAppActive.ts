import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

function isActive(state: string | null | undefined): boolean {
  return (state ?? 'active') === 'active';
}

export function useAppActive(): boolean {
  const [active, setActive] = useState<boolean>(() =>
    isActive(AppState.currentState),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setActive(isActive(state));
    });
    return () => {
      subscription.remove();
    };
  }, []);

  return active;
}
