import { useSyncExternalStore } from 'react';
import { useSettings } from './settings';

function mediaQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
}

function subscribe(l: () => void): () => void {
  const mq = mediaQuery();
  mq?.addEventListener('change', l);
  return () => mq?.removeEventListener('change', l);
}

/** True when the system asks for reduced motion or the user chose it in Settings. */
export function useReducedMotion(): boolean {
  const system = useSyncExternalStore(subscribe, () => mediaQuery()?.matches ?? false, () => false);
  const { motion } = useSettings();
  return motion === 'reduce' || (motion === 'system' && system);
}
