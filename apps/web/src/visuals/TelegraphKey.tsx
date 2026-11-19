import { useId } from 'react';

export interface TelegraphKeyProps {
  down: boolean;
  className?: string;
}

/** A straight key in walnut and brass. The lever dips and the contact sparks on every element. */
export default function TelegraphKey({ down, className }: TelegraphKeyProps) {
  const uid = useId().replace(/:/g, '');
  const brass = `kbrass-${uid}`;
  const wood = `kwood-${uid}`;
  const spark = `kspark-${uid}`;
  return (
    <svg className={`telegraph-key${down ? ' is-down' : ''} ${className ?? ''}`} viewBox="0 0 320 150" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={brass} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f6dc9b" />
          <stop offset="50%" stopColor="#c99a4b" />
          <stop offset="100%" stopColor="#6e4f20" />
        </linearGradient>
        <linearGradient id={wood} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5a3b22" />
          <stop offset="100%" stopColor="#24160c" />
        </linearGradient>
        <radialGradient id={spark}>
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="35%" stopColor="#a8ffe0" />
          <stop offset="100%" stopColor="#a8ffe0" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="160" cy="138" rx="150" ry="9" fill="#000" opacity="0.5" />
      <rect x="18" y="104" width="284" height="30" rx="8" fill={`url(#${wood})`} stroke="#7d5a26" strokeWidth="1.5" />
      <rect x="30" y="98" width="260" height="10" rx="3" fill={`url(#${brass})`} />
      {/* pivot post */}
      <rect x="228" y="62" width="22" height="40" rx="4" fill={`url(#${brass})`} />
      <circle cx="239" cy="70" r="6" fill="#3a2a14" />
      {/* contact */}
      <rect x="92" y="88" width="20" height="12" rx="3" fill={`url(#${brass})`} />
      <circle className="key-spark" cx="102" cy="86" r="16" fill={`url(#${spark})`} />
      {/* lever */}
      <g className="key-lever">
        <rect x="56" y="62" width="196" height="12" rx="6" fill={`url(#${brass})`} />
        <rect x="96" y="74" width="12" height="10" rx="2" fill="#8a6a30" />
        <rect x="236" y="56" width="10" height="24" rx="3" fill="#8a6a30" />
        {/* knob */}
        <ellipse cx="58" cy="60" rx="34" ry="10" fill="#120b07" />
        <rect x="26" y="34" width="64" height="26" rx="12" fill="#1c130c" stroke="#7d5a26" strokeWidth="1.5" />
        <ellipse cx="58" cy="36" rx="32" ry="8" fill="#2c1e13" stroke="#c99a4b" strokeOpacity="0.6" />
      </g>
    </svg>
  );
}
