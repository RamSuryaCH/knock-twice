import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../lib/motion';
import type { PlayerView } from '../../output/player';
import { SeanceScene } from './scene';
import '../../styles/seance3d.css';

/**
 * The seance table in three.js: a walnut spirit board on velvet, candles and
 * a planchette that glides to `view.current` and glows while `view.keyDown`.
 *
 * Decorative only (aria-hidden); the same text always exists as real text
 * elsewhere. Load it with React.lazy so three.js stays in its own chunk.
 * Reduced motion draws one still frame per change. If WebGL is missing or the
 * context is lost, it renders nothing and calls `onFallback`.
 */
export interface SeanceTable3DProps {
  view: PlayerView;
  /**
   * Accepted for parity with Apparatus. The parent owns any idle loop and
   * passes the resulting view; this component never schedules on its own.
   */
  idleText?: string;
  className?: string;
  onFallback?: () => void;
}

export default function SeanceTable3D({ view, className, onFallback }: SeanceTable3DProps) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  const fallbackRef = useRef(onFallback);
  const sceneRef = useRef<SeanceScene | null>(null);
  const syncRef = useRef<() => void>(() => undefined);
  const [failed, setFailed] = useState(false);

  // Before paint on every commit: the frame loop reads the newest view.
  useLayoutEffect(() => {
    viewRef.current = view;
    fallbackRef.current = onFallback;
  });

  useEffect(() => {
    const el = host.current;
    if (el === null) return;
    let scene: SeanceScene | null = null;
    let gone = false;
    const fail = (): void => {
      if (gone) return;
      gone = true;
      scene?.dispose();
      sceneRef.current = null;
      setFailed(true);
      fallbackRef.current?.();
    };
    try {
      scene = new SeanceScene(el, {
        input: () => ({ current: viewRef.current.current, keyDown: viewRef.current.keyDown }),
        still: () => reducedRef.current,
        onLost: fail,
      });
    } catch {
      fail();
      return;
    }
    const s = scene;
    sceneRef.current = s;

    let visible = document.visibilityState !== 'hidden';
    let onScreen = true;
    const sync = (): void => {
      if (gone) return;
      s.setRunning(visible && onScreen && !reducedRef.current);
    };
    syncRef.current = sync;

    const onVisibility = (): void => {
      visible = document.visibilityState !== 'hidden';
      sync();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const ro =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver((entries) => {
            const box = entries[0]?.contentRect;
            if (box !== undefined) s.resize(box.width, box.height);
          })
        : null;
    ro?.observe(el);
    s.resize(el.clientWidth, el.clientHeight);

    const io =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(
            (entries) => {
              const last = entries[entries.length - 1];
              if (last !== undefined) onScreen = last.isIntersecting;
              sync();
            },
            { rootMargin: '64px' },
          )
        : null;
    io?.observe(el);

    s.load().then(sync, fail);

    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', onVisibility);
      ro?.disconnect();
      io?.disconnect();
      syncRef.current = () => undefined;
      sceneRef.current = null;
      s.dispose();
    };
  }, []);

  useEffect(() => {
    reducedRef.current = reduced;
    syncRef.current();
  }, [reduced]);

  // Still mode re-renders only when what the frame shows changes.
  useEffect(() => {
    if (reduced) sceneRef.current?.renderStill();
  }, [reduced, view.current, view.keyDown]);

  if (failed) return null;
  return <div ref={host} className={`seance3d${reduced ? ' is-still' : ''}${className ? ` ${className}` : ''}`} aria-hidden="true" />;
}
