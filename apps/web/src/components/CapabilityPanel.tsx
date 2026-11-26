import { useEffect, useState } from 'react';
import { detectCapabilities, type Capability } from '../output/capabilities';

interface CapabilityPanelProps {
  compact?: boolean;
  /** Heading level. Use 3 when the panel sits inside a page section that already has an h2. */
  level?: 2 | 3;
}

/** Honest list of what this device can and cannot do, with what to use instead. */
export default function CapabilityPanel({ compact = false, level = 2 }: CapabilityPanelProps) {
  const [caps, setCaps] = useState<Capability[] | null>(null);
  useEffect(() => setCaps(detectCapabilities()), []);
  const Heading = level === 3 ? 'h3' : 'h2';
  return (
    <section className={`capabilities${compact ? ' is-compact' : ''}`} aria-labelledby="caps-title">
      <Heading id="caps-title" className={compact ? 'h4' : 'h3'}>
        What this device can do
      </Heading>
      {caps === null ? (
        <p className="muted">Checking this browser...</p>
      ) : (
        <ul className="caps-list">
          {caps.map((c) => (
            <li key={c.id} className={`cap ${c.available ? 'is-yes' : 'is-no'}`}>
              <span className="cap-icon" aria-hidden="true">
                {c.available ? (
                  <svg viewBox="0 0 20 20" width="20" height="20">
                    <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <path d="M6 10.5l2.6 2.6L14.5 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 20 20" width="20" height="20">
                    <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.5" />
                    <path d="M7 7l6 6M13 7l-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                )}
              </span>
              <span className="cap-label">
                {c.label}
                <span className="cap-status">{c.available ? 'Available' : 'Not available'}</span>
              </span>
              {!compact && <span className="cap-detail">{c.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
