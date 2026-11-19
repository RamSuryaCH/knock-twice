import { useEffect } from 'react';

/**
 * Keep the screen on while `active`. When the screen sleeps, timers are
 * throttled, vibration stops and the socket eventually drops, which a reader
 * who relies on touch alone cannot notice. Browsers release the lock when the
 * page is hidden, so it is requested again whenever the page becomes visible.
 * Silently does nothing where the Screen Wake Lock API is missing.
 */

interface WakeLockSentinelLike {
  release(): Promise<void>;
}

interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}

export function wakeLockApi(nav: Navigator | undefined = typeof navigator === 'undefined' ? undefined : navigator): WakeLockLike | undefined {
  return (nav as (Navigator & { wakeLock?: WakeLockLike }) | undefined)?.wakeLock;
}

export function useWakeLock(active = true): void {
  useEffect(() => {
    const api = wakeLockApi();
    if (!active || api === undefined) return;
    let lock: WakeLockSentinelLike | null = null;
    let disposed = false;

    const acquire = (): void => {
      if (document.visibilityState !== 'visible') return;
      api
        .request('screen')
        .then((l) => {
          if (disposed) void l.release().catch(() => undefined);
          else lock = l;
        })
        .catch(() => undefined);
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') acquire();
    };

    acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void lock?.release().catch(() => undefined);
      lock = null;
    };
  }, [active]);
}
