import { useRef, useState, type PointerEvent } from 'react';
import { SHORTCUTS } from '@knock-twice/morse-core';
import { useReducedMotion } from '../lib/motion';

/**
 * "Words the spirits taught us": the reader shortcuts, written in ghost ink
 * on a dark wall. A lantern follows the pointer and reveals them. The words
 * are always real text in the DOM (a list), so screen readers and axe read
 * them normally; only the visual is masked. Touch users, keyboard users and
 * reduced motion get the whole wall lit, and anyone can light it with the
 * button.
 */

const MEANING: Readonly<Record<string, string>> = {
  YES: 'Answer yes',
  NO: 'Answer no',
  HELP: 'I need help now',
  WATER: 'I need water',
  LOVE: 'I love you',
  PAIN: 'I am in pain',
  REPEAT: 'Say that again',
};

const symbols = (code: string): string => code.replace(/\./g, '\u2022').replace(/-/g, '\u2014');

export default function LanternWall() {
  const reduced = useReducedMotion();
  const wall = useRef<HTMLDivElement | null>(null);
  const [lit, setLit] = useState(false);
  const [hovering, setHovering] = useState(false);
  const fullyLit = lit || reduced;

  const move = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.pointerType !== 'mouse') return;
    const el = wall.current;
    if (el === null) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--lx', `${e.clientX - r.left}px`);
    el.style.setProperty('--ly', `${e.clientY - r.top}px`);
    if (!hovering) setHovering(true);
  };

  return (
    <div className="lantern">
      <div
        ref={wall}
        className={`lantern-wall${fullyLit ? ' is-lit' : ''}${hovering ? ' is-hovering' : ''}`}
        onPointerMove={move}
        onPointerLeave={() => setHovering(false)}
      >
        <ul className="lantern-words">
          {Object.entries(SHORTCUTS).map(([word, code]) => (
            <li key={word} className="lantern-word">
              <span className="lantern-code" aria-hidden="true">
                {symbols(code)}
              </span>
              <span className="sr-only">{`Morse ${code.split('').map((c) => (c === '.' ? 'dot' : 'dash')).join(' ')}: `}</span>
              <span className="lantern-name">{word}</span>
              <span className="lantern-meaning">{MEANING[word] ?? ''}</span>
            </li>
          ))}
        </ul>
        <div className="lantern-glow" aria-hidden="true" />
      </div>
      <div className="lantern-foot">
        {!reduced && (
          <button type="button" className="btn btn-ghost btn-small" aria-pressed={lit} onClick={() => setLit((v) => !v)}>
            Light the whole wall
          </button>
        )}
        <p className="muted small">
          One knock pattern, one word. Each code is one ITU Morse leaves unused, so it can never be mistaken for a letter.
        </p>
      </div>
    </div>
  );
}
