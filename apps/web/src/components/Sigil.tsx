import { useId } from 'react';

/** The Knock Twice mark: a planchette lens over two knocks (dot dot). */
export default function Sigil({ size = 36, className }: { size?: number; className?: string }) {
  const id = `sigil-${useId().replace(/:/g, '')}`;
  return (
    <svg className={`sigil ${className ?? ''}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f6dc9b" />
          <stop offset="55%" stopColor="#c99a4b" />
          <stop offset="100%" stopColor="#7d5a26" />
        </linearGradient>
      </defs>
      <path
        d="M32 4 C 48 6 58 22 56 36 C 54 50 44 58 32 58 C 20 58 10 50 8 36 C 6 22 16 6 32 4 Z"
        fill="#120b07"
        stroke={`url(#${id})`}
        strokeWidth="3"
      />
      <circle cx="32" cy="30" r="11" fill="none" stroke={`url(#${id})`} strokeWidth="2.5" />
      <circle className="sigil-knock" cx="27" cy="30" r="2.6" fill="#a8ffe0" />
      <circle className="sigil-knock sigil-knock-2" cx="37" cy="30" r="2.6" fill="#a8ffe0" />
      <circle cx="20" cy="47" r="1.8" fill="#c99a4b" />
      <circle cx="44" cy="47" r="1.8" fill="#c99a4b" />
    </svg>
  );
}
