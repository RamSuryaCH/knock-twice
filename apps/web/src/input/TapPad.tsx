import { useEffect, useId, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { TapController } from './TapController';
import type { TapView } from './useTap';

export interface TapPadProps {
  view: TapView;
  controller: TapController;
  /** Accessible name, e.g. "Tap pad for your reply". */
  label: string;
  /** Visual size: 'full' fills its container (the tapper's screen). */
  size?: 'full' | 'panel';
  /** Listen to Space anywhere on the page (tutorial and tour on a laptop). */
  globalKeys?: boolean;
  disabled?: boolean;
  hint?: string;
}

const SWIPE_PX = 64;

/**
 * The whole-surface Morse key. Press anywhere for a dot or a dash, hold to
 * send, swipe right to accept the suggested word, swipe left to erase.
 * Keyboard: Space or Enter is the key, Right Arrow accepts, Backspace erases.
 */
export default function TapPad({ view, controller, label, size = 'panel', globalKeys = false, disabled = false, hint }: TapPadProps) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const keyDown = useRef(false);
  const helpId = useId();

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    controller.down(e.timeStamp);
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    const s = start.current;
    if (s === null || s.id !== e.pointerId) return;
    start.current = null;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > 1.5 * Math.abs(dy)) controller.up(dx > 0 ? 'accept' : 'erase', e.timeStamp);
    else controller.up(undefined, e.timeStamp);
  };

  const onPointerCancel = (): void => {
    start.current = null;
    controller.cancelPress();
  };

  const handleKey = (key: string, type: 'down' | 'up', repeat: boolean, stamp?: number): boolean => {
    if (disabled) return false;
    if (key === ' ' || key === 'Enter') {
      if (type === 'down' && !repeat && !keyDown.current) {
        keyDown.current = true;
        controller.down(stamp);
      } else if (type === 'up' && keyDown.current) {
        keyDown.current = false;
        controller.up(undefined, stamp);
      }
      return true;
    }
    if (type === 'down' && key === 'ArrowRight') {
      controller.acceptPrediction();
      return true;
    }
    if (type === 'down' && key === 'Backspace') {
      controller.erase();
      return true;
    }
    return false;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (globalKeys) return;
    if (handleKey(e.key, 'down', e.repeat, e.timeStamp)) e.preventDefault();
  };
  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (globalKeys) return;
    if (handleKey(e.key, 'up', false, e.timeStamp)) e.preventDefault();
  };

  useEffect(() => {
    if (!globalKeys) return;
    const isTyping = (t: EventTarget | null): boolean =>
      t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const down = (e: globalThis.KeyboardEvent): void => {
      if (isTyping(e.target)) return;
      // Leave Enter and Space alone on buttons and links so they still activate.
      if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLElement && e.target.closest('button, a, summary') !== null) return;
      if (handleKey(e.key, 'down', e.repeat, e.timeStamp)) e.preventDefault();
    };
    const up = (e: globalThis.KeyboardEvent): void => {
      if (handleKey(e.key, 'up', false, e.timeStamp)) e.preventDefault();
    };
    const blur = (): void => {
      keyDown.current = false;
      controller.cancelPress();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  });

  const draft = view.draft.trim();
  return (
    <div className={`tappad tappad-${size}${view.pressed ? ' is-pressed' : ''}${view.armed ? ' is-armed' : ''}${disabled ? ' is-disabled' : ''}`}>
      <div className="tappad-stage">
      <div
        className="tappad-surface"
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-describedby={helpId}
        aria-disabled={disabled}
        aria-pressed={view.pressed}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={() => start.current !== null && onPointerCancel()}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onContextMenu={(e) => e.preventDefault()}
      />
      <span className="tappad-ripple" aria-hidden="true" />
      <span className="tappad-ring" aria-hidden="true" />
      <div className="tappad-readout" aria-hidden="true">
        <span className="tappad-draft">{draft === '' ? (view.pending === '' ? 'Tap' : '\u00a0') : draft}</span>
        <span className="tappad-pending">{view.pending === '' ? '\u00a0' : view.pending.replace(/\./g, '\u2022').replace(/-/g, '\u2013')}</span>
      </div>
      <span className="tappad-state" aria-hidden="true">
        {view.armed ? 'Release to send' : view.pressed ? 'Holding' : hint ?? 'Tap, hold to send'}
      </span>
      </div>

      <div className="tappad-meta">
        <span className="tappad-wpm" title="Estimated speed, learned from your taps">
          <span className="sr-only">Estimated speed </span>
          {view.wpm} WPM
        </span>
        <div className="tappad-predictions" role="group" aria-label="Suggested words">
          {view.predictions.map((w, i) => (
            <button key={w} type="button" className="chip" onClick={() => controller.acceptPrediction(w)} disabled={disabled}>
              {i === 0 && <span aria-hidden="true">{'\u2192 '}</span>}
              {w.toLowerCase()}
            </button>
          ))}
        </div>
        <div className="tappad-actions">
          <button type="button" className="btn btn-ghost btn-small" onClick={() => controller.erase()} disabled={disabled || draft === ''}>
            Erase
          </button>
          <button type="button" className="btn btn-small" onClick={() => controller.send()} disabled={disabled || draft === ''}>
            Send
          </button>
        </div>
      </div>

      <p id={helpId} className="sr-only">
        Press Space or Enter for each dot or dash. Short is a dot, long is a dash. Hold for more than a second to send. Right
        Arrow accepts the suggested word, Backspace erases. Your message so far: {draft === '' ? 'empty' : draft.toLowerCase()}.
      </p>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {view.announcement}
      </div>
    </div>
  );
}
