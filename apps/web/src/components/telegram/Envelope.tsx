import { useId, type CSSProperties } from 'react';
import WaxSeal from './WaxSeal';

export type EnvelopePhase = 'sealed' | 'opening';

/**
 * The sealed envelope: aged parchment with a deckled edge, a wax seal on the
 * flap, and the corner of a telegram form inside. Purely decorative and
 * aria-hidden; the screen owns the real button and the live status.
 */
export default function Envelope({ phase }: { phase: EnvelopePhase }) {
  const id = `tg-deckle-${useId().replace(/:/g, '')}`;
  const style = { '--tg-deckle': `url(#${id})` } as CSSProperties;
  return (
    <div className={`tg-envelope is-${phase}`} style={style} aria-hidden="true">
      <svg className="tg-defs" width="0" height="0" focusable="false">
        <filter id={id} x="-3%" y="-3%" width="106%" height="106%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="13" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="5" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <div className="tg-env-glow" />
      <div className="tg-env-back tg-deckled" />
      <div className="tg-env-letter">
        <span className="tg-env-letter-head">KIROWEEN TELEGRAPH CO.</span>
        <span className="tg-env-letter-line" />
        <span className="tg-env-letter-line tg-env-letter-line-short" />
      </div>
      <div className="tg-env-front tg-deckled">
        <div className="tg-env-front-face" />
      </div>
      <p className="tg-env-postmark">
        <span>VIA SPIRIT WIRE</span>
        <span>HYDESVILLE</span>
      </p>
      <div className="tg-env-flap tg-deckled">
        <div className="tg-env-flap-face" />
      </div>
      <div className="tg-seal">
        <WaxSeal className="tg-seal-half tg-seal-left" />
        <WaxSeal className="tg-seal-half tg-seal-right" />
      </div>
    </div>
  );
}
