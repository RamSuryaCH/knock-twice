import { useEffect, useRef } from 'react';
import { useReducedMotion } from '../lib/motion';

interface Mote {
  x: number;
  y: number;
  r: number;
  vy: number;
  phase: number;
  sway: number;
  hue: number;
  alpha: number;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/**
 * Drifting ectoplasm motes on a canvas. Decorative only: aria-hidden, behind
 * content, paused when the tab is hidden, and frozen into one still frame
 * under reduced motion.
 */
export default function Ectoplasm({ density = 46, className }: { density?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return;
    const rand = seeded(1848);
    let width = 0;
    let height = 0;
    let motes: Mote[] = [];
    let raf = 0;
    let last = 0;

    const resize = (): void => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (motes.length === 0) {
        motes = Array.from({ length: density }, () => ({
          x: rand() * width,
          y: rand() * height,
          r: 8 + rand() * 46,
          vy: 6 + rand() * 16,
          phase: rand() * Math.PI * 2,
          sway: 10 + rand() * 30,
          hue: 150 + rand() * 30,
          alpha: 0.05 + rand() * 0.11,
        }));
      }
      draw(0);
    };

    const draw = (t: number): void => {
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';
      for (const m of motes) {
        const x = m.x + Math.sin(t / 2400 + m.phase) * m.sway;
        const g = ctx.createRadialGradient(x, m.y, 0, x, m.y, m.r);
        g.addColorStop(0, `hsla(${m.hue}, 100%, 82%, ${m.alpha})`);
        g.addColorStop(1, `hsla(${m.hue}, 100%, 60%, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    };

    const frame = (t: number): void => {
      const dt = last === 0 ? 16 : Math.min(64, t - last);
      last = t;
      for (const m of motes) {
        m.y -= (m.vy * dt) / 1000;
        if (m.y < -m.r) {
          m.y = height + m.r;
          m.x = rand() * width;
        }
      }
      draw(t);
      raf = requestAnimationFrame(frame);
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const start = (): void => {
      if (reduced || document.hidden || raf !== 0) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = (): void => {
      if (raf !== 0) cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = (): void => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVisibility);
    start();

    return () => {
      stop();
      ro?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [density, reduced]);

  return <canvas ref={ref} className={`ectoplasm ${className ?? ''}`} aria-hidden="true" data-paused={reduced ? 'true' : 'false'} />;
}
