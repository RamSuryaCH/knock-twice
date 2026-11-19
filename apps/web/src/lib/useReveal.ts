import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from './motion';

/**
 * True once the element has scrolled at least `amount` into view. Used to
 * light candles and raise graves as the page is read. Under reduced motion,
 * or without IntersectionObserver, it is true from the start, so content is
 * never hidden behind an effect.
 */
export function useReveal<T extends Element>(amount = 0.35): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (shown) return;
    const el = ref.current;
    if (reduced || el === null || typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: amount },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [amount, reduced, shown]);

  return [ref, shown];
}
