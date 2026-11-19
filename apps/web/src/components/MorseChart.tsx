import { codeFor } from '@knock-twice/morse-core';

/** Letters with their Morse drawn as dots and bars (and spelled out for screen readers). */
export default function MorseChart({ letters, active }: { letters: string; active?: string | null }) {
  const unique = [...new Set(letters.toUpperCase().replace(/[^A-Z0-9]/g, '').split(''))];
  return (
    <ul className="morse-chart" aria-label="Morse for these letters">
      {unique.map((ch) => {
        const code = codeFor(ch) ?? '';
        const spoken = [...code].map((c) => (c === '.' ? 'short' : 'long')).join(' ');
        return (
          <li key={ch} className={`morse-cell${active === ch ? ' is-active' : ''}`}>
            <span className="morse-letter">{ch}</span>
            <span className="morse-code" aria-hidden="true">
              {[...code].map((c, i) => (
                <span key={i} className={c === '.' ? 'mark-dot' : 'mark-dash'} />
              ))}
            </span>
            <span className="sr-only">: {spoken}</span>
          </li>
        );
      })}
    </ul>
  );
}
