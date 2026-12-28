import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { localTurnKey } from '@/game/turn';
import {
  configureTurnNotifications,
  presentTurnNotification,
} from '@/notifications/turnNotifications';
import { useSession, type SessionStore } from '@/store/session';

export interface TurnNotificationBridgeProps {
  session?: SessionStore;
}

export function TurnNotificationBridge({
  session = useSession,
}: TurnNotificationBridgeProps = {}) {
  const view = session((state) => state.view);
  const eventKey = session((state) => state.eventKey);
  const [appState, setAppState] = useState<string>(
    AppState.currentState ?? 'active',
  );
  const configuredRef = useRef(false);
  const activeKeyRef = useRef<string | null>(null);
  const lastNotifiedKeyRef = useRef<string | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      setAppState(next);
    });
    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (view === null || configuredRef.current) {
      return;
    }
    configuredRef.current = true;
    void configureTurnNotifications().catch(() => undefined);
  }, [view]);

  useEffect(() => {
    const key = view === null ? null : localTurnKey(view);
    activeKeyRef.current = key;
    if (key === null || view === null) {
      lastNotifiedKeyRef.current = null;
      return;
    }
    if (appState === 'active') {
      return;
    }
    if (key === lastNotifiedKeyRef.current || key === inFlightKeyRef.current) {
      return;
    }
    inFlightKeyRef.current = key;
    void presentTurnNotification(view)
      .then((presented) => {
        if (inFlightKeyRef.current !== key) {
          return;
        }
        if (presented && activeKeyRef.current === key) {
          lastNotifiedKeyRef.current = key;
        }
        inFlightKeyRef.current = null;
      })
      .catch(() => {
        if (inFlightKeyRef.current === key) {
          inFlightKeyRef.current = null;
        }
      });
  }, [appState, view, eventKey]);

  return null;
}
