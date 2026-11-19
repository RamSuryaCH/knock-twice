import { useEffect, useRef } from 'react';

export interface TelegramTapeProps {
  /** Morse marks: '.', '-', ' ' between letters and ' / ' between words. */
  marks: string;
  /** Decoded text printed under the marks. */
  text?: string;
  label?: string;
  live?: boolean;
  className?: string;
}

/**
 * A strip of telegram paper that prints dots and dashes as they happen and
 * scrolls itself to the newest mark. aria-hidden: the decoded text is always
 * announced through a real live region by the screen that owns the tape.
 */
export default function TelegramTape({ marks, text, label = 'TELEGRAM', live = false, className }: TelegramTapeProps) {
  const strip = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = strip.current;
    if (el !== null) el.scrollLeft = el.scrollWidth;
  }, [marks]);

  const groups = marks.split(' ');
  return (
    <div className={`tape ${live ? 'is-live' : ''} ${className ?? ''}`} aria-hidden="true">
      <div className="tape-head">
        <span>{label}</span>
        <span className="tape-stamp">KT-2026</span>
      </div>
      <div className="tape-strip" ref={strip}>
        <div className="tape-marks">
          {groups.map((g, i) =>
            g === '/' ? (
              <span key={i} className="tape-word" />
            ) : (
              <span key={i} className="tape-letter">
                {[...g].map((m, j) => (
                  <span key={j} className={m === '.' ? 'mark-dot' : 'mark-dash'} />
                ))}
              </span>
            ),
          )}
          <span className="tape-cursor" />
        </div>
      </div>
      {text !== undefined && <div className="tape-text">{text === '' ? '\u00a0' : text.replace(/[<>]/g, '')}</div>}
    </div>
  );
}
