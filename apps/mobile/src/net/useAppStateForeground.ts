import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

export function useAppStateForeground(
  onChange: (foreground: boolean) => void,
): void {
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      onChangeRef.current(state === 'active');
    });
    return () => {
      subscription.remove();
    };
  }, []);
}
