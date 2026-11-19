/** Three small candles for the HUD. Lit ones have a flame; snuffed ones trail smoke. Text equivalent for AT. */
export default function HuntCandles({ lit, total = 3 }: { lit: number; total?: number }) {
  return (
    <span className="gh-candles">
      <span className="gh-candle-row" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => {
          const on = i < lit;
          return (
            <svg key={i} className={`gh-candle${on ? ' is-lit' : ' is-out'}`} viewBox="0 0 24 40" focusable="false">
              {on ? (
                <path className="gh-candle-flame" d="M12 3 C16 9 17 13 14.5 16 C13.5 17 10.5 17 9.5 16 C7 13 8 9 12 3 Z" />
              ) : (
                <path className="gh-candle-smoke" d="M12 16 C9 12 15 10 12 6 C10 4 13 2 12 0" />
              )}
              <path className="gh-candle-wick" d="M12 16 V19" />
              <rect className="gh-candle-wax" x="7" y="19" width="10" height="19" rx="2" />
            </svg>
          );
        })}
      </span>
      <span className="sr-only">
        {lit} of {total} candles lit
      </span>
    </span>
  );
}
