import { useEffect } from 'react';

import { useSession, type SessionStore } from '@/store/session';
import { useWalletStore } from '@/store/wallet';

export interface WalletReporterProps {
  session?: SessionStore;
}

export function WalletReporter({
  session = useSession,
}: WalletReporterProps = {}) {
  const status = session((state) => state.status);
  const synced = session((state) => state.synced);
  const points = useWalletStore((state) => state.points);

  useEffect(() => {
    if (status !== 'open' || !synced) {
      return;
    }
    try {
      session.getState().reportWallet(points);
    } catch {
      // Reporting is best effort and must never break rendering.
    }
  }, [session, status, synced, points]);

  return null;
}
