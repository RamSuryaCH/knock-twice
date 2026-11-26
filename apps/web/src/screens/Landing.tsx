import { Component, lazy, Suspense, useState, useSyncExternalStore, type ReactNode } from 'react';
import '../styles/landing.css';
import CapabilityPanel from '../components/CapabilityPanel';
import Layout from '../components/Layout';
import { swell, useHauntKeyDown } from '../lib/haunt';
import { Link } from '../lib/router';
import { knockTwice } from '../lib/sfx';
import { useReveal } from '../lib/useReveal';
import { usePlayer } from '../output/player';
import { useSettings } from '../lib/settings';
import Apparatus, { useShownView } from '../visuals/Apparatus';
import TelegramTape from '../visuals/TelegramTape';
import Bats from '../visuals/Bats';
import Candle from '../visuals/Candle';
import Ectoplasm from '../visuals/Ectoplasm';
import HauntedSkyline from '../visuals/HauntedSkyline';
import LanternWall from '../visuals/LanternWall';
import TarotEmblem, { type Emblem } from '../visuals/TarotEmblem';

const GRAVES: ReadonlyArray<{ year: string; span: string; morse: string; title: string; body: string; risen?: boolean }> = [
  {
    year: '1844',
    span: 'Born 1844',
    morse: '.---- ---.. ....- ....-',
    title: 'The wire learns to speak',
    body: 'On 24 May 1844 Samuel Morse keyed "What hath God wrought" from Washington to Baltimore. For the first time a thought crossed a country faster than a horse.',
  },
  {
    year: '1848',
    span: 'Hydesville, 1848',
    morse: '.---- ---.. ....- ---..',
    title: 'The spirits learn to knock',
    body: 'Four years later in Hydesville, New York, the Fox sisters asked the dead to answer in raps. The seance was born. Margaret Fox later admitted the knocks were their own. The spirits were a hoax. The need to be heard was real.',
  },
  {
    year: '2013',
    span: '1850 to 2013',
    morse: '..--- ----- .---- ...--',
    title: 'The last telegram',
    body: 'On 14 July 2013 India sent its final telegram, closing a service that had carried births, deaths and exam results for 163 years. Queues formed at counters to send one last message home.',
  },
  {
    year: '2026',
    span: 'Risen on Kiroween',
    morse: '..--- ----- ..--- -....',
    title: 'The knock comes back',
    body: 'Knock Twice raises the telegraph from the dead for the people who never stopped needing it. Deafblind people already talk through touch: tactile sign, letters printed on the palm, and for some, Morse tapped onto the hand. Now a phone can do the tapping, and the other person can be anywhere.',
    risen: true,
  },
];

const STEPS: ReadonlyArray<{ title: string; body: string }> = [
  { title: 'Speak', body: 'A friend talks or types. Speech recognition hears English and Hindi.' },
  { title: 'Shorten', body: 'Long sentences become telegram style, so "Are you okay?" is felt as "R U OK?" in half the time.' },
  { title: 'Feel', body: 'The phone pulses each letter in Morse: short and long, at a speed the reader chooses.' },
  { title: 'Knock back', body: 'The reader taps anywhere on the screen. The app learns their rhythm and speaks the reply aloud.' },
];

const CARDS: ReadonlyArray<{ numeral: string; arcana: string; emblem: Emblem; title: string; body: string; short: string; to: string; cta: string; feature?: boolean }> = [
  {
    numeral: 'I',
    arcana: 'The Judge',
    emblem: 'eye',
    title: 'Quick tour',
    body: 'The whole two-way loop in under a minute on one laptop. Press Space to knock, or let the spirits do it for you.',
    short: 'The whole two-way loop in under a minute.',
    to: '/tour',
    cta: 'Begin the tour',
    feature: true,
  },
  { numeral: 'II', arcana: 'The Student', emblem: 'candle', title: 'Learn', body: 'Feel E and T, then SOS, then a word, then your first reply. Five short lessons.', short: 'Five short lessons, from E and T to your first reply.',
    to: '/tutorial', cta: 'Start lessons' },
  {
    numeral: 'III',
    arcana: 'The Table',
    emblem: 'hands',
    title: 'Face to face',
    body: 'One phone on the table. The top half listens to the speaker, the bottom half is a key for the reader.',
    short: 'One phone on the table, shared by two people.',
    to: '/face',
    cta: 'Sit together',
  },
  {
    numeral: 'IV',
    arcana: 'The Wire',
    emblem: 'wire',
    title: 'Pair two devices',
    body: 'A carer on a laptop, the reader on a phone in their pocket. Join with a six letter code or a QR scan.',
    short: 'Two devices joined with a six letter code.',
    to: '/pair',
    cta: 'Pair now',
  },
  {
    numeral: 'V',
    arcana: 'The Hunter',
    emblem: 'ghost',
    title: 'Ghost hunt',
    body: 'A Morse game. Ghosts drift down a hallway carrying letters, and you knock each one home. Calm mode and play by feel alone.',
    short: 'A Morse game you can play by feel alone.',
    to: '/hunt',
    cta: 'Enter the hall',
  },
  {
    numeral: 'VI',
    arcana: 'The Messenger',
    emblem: 'envelope',
    title: 'Haunted telegram',
    body: 'Seal a message in wax inside a link. Whoever opens it feels your words as vibration. Nothing is stored on a server.',
    short: 'A message sealed in a link, felt as vibration.',
    to: '/telegram',
    cta: 'Send a telegram',
  },
];

const CHARMS: ReadonlyArray<{ title: string; body: string; glyph: string }> = [
  { title: 'Touch first', glyph: '\u2726', body: 'Every screen can be used without sight or hearing. The tap pad is the whole screen, and every action has a key.' },
  { title: 'Learns your hand', glyph: '\u263D', body: 'No speed setting needed for tapping. The decoder learns a slow beginner and a fast veteran from their first letters.' },
  { title: 'Offline by default', glyph: '\u2020', body: 'Lessons, face-to-face talk and the Morse engine all run on the phone. Only pairing needs a connection.' },
  { title: 'Private', glyph: '\u2625', body: 'No accounts and no tracking. Paired rooms live in memory for an hour and are gone when both people leave.' },
  { title: 'Safe light', glyph: '\u2600', body: 'Flash mode never blinks more than three times a second, the WCAG limit for photosensitive seizures.' },
  { title: 'Cheap phones welcome', glyph: '\u2727', body: 'A web app, not a store download. It runs on any recent Android phone and in any modern browser.' },
];

const TITLE_A = 'Knock twice';

const PEOPLE: ReadonlyArray<{ glyph: string; title: string; body: string }> = [
  {
    glyph: '.-.',
    title: 'The reader',
    body: 'A deafblind person who reads Morse by touch, or is learning it. They feel each message as pulses and tap their reply anywhere on the screen.',
  },
  {
    glyph: '.--.',
    title: 'The people around them',
    body: 'Family, carers, a nurse. They just talk or type, and hear the reply spoken aloud. They never need to learn Morse.',
  },
  {
    glyph: '.--',
    title: 'Where',
    body: 'In the same room on one phone, split into a speaker half and a reader half. Or on two phones anywhere, joined with a six letter code.',
  },
];

const KIRO_LINKS: ReadonlyArray<{ href: string; label: string }> = [
  { href: 'https://github.com/RamSuryaCH/knock-twice/blob/main/KIRO_USAGE.md', label: 'How it was built' },
  { href: 'https://github.com/RamSuryaCH/knock-twice/tree/main/.kiro/specs', label: 'Specs' },
  { href: 'https://github.com/RamSuryaCH/knock-twice', label: 'Source' },
];

const NARROW = '(max-width: 760px)';

function subscribeNarrow(l: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const mq = window.matchMedia(NARROW);
  mq.addEventListener('change', l);
  return () => mq.removeEventListener('change', l);
}

/** True on phone widths, where the graves become a sideways scroller. False on the server. */
function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW).matches,
    () => false,
  );
}

const SeanceTable3D = lazy(() => import('../visuals/three/SeanceTable3D'));

/** If the 3D chunk fails to load or throws, fall back to the SVG table. */
class TableBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function hasWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return c.getContext('webgl2') !== null || c.getContext('webgl') !== null;
  } catch {
    return false;
  }
}

/** The seance table: the 3D scene with the telegram tape, or the SVG apparatus. */
function SeanceTable({ view }: { view: ReturnType<typeof usePlayer>['view'] }) {
  const { theme } = useSettings();
  const [webgl] = useState(hasWebGL);
  const [lost, setLost] = useState(false);
  const shown = useShownView(view, 'KNOCK TWICE', true);
  const svg = <Apparatus view={shown} tapeLabel="TELEGRAM" />;
  if (!webgl || lost || theme === 'contrast') return svg;
  return (
    <div className="table3d">
      <TableBoundary fallback={svg}>
        <Suspense fallback={<div className="seance3d seance3d-loading" aria-hidden="true" />}>
          <SeanceTable3D view={shown} onFallback={() => setLost(true)} />
        </Suspense>
      </TableBoundary>
      <div aria-hidden="true">
        <TelegramTape marks={shown.tape} text={shown.printed} label="TELEGRAM" live={shown.playing} />
      </div>
    </div>
  );
}

function Graves() {
  const [ref, shown] = useReveal<HTMLOListElement>(0.15);
  const narrow = useNarrow();
  return (
    <>
      <p id="graves-hint" className="graves-hint muted small">
        <span aria-hidden="true">&#x2192; </span>Swipe sideways, or use the arrow keys, to read all four stones.
      </p>
      <div
        className="graves-scroller"
        {...(narrow
          ? { tabIndex: 0, role: 'region', 'aria-label': 'Four headstones, scrolls sideways', 'aria-describedby': 'graves-hint' }
          : {})}
      >
        <ol ref={ref} className={`graves${shown ? ' is-shown' : ''}`}>
          {GRAVES.map((g, i) => (
            <li key={g.year} className={`grave${g.risen === true ? ' is-risen' : ''}`} style={{ ['--i' as string]: String(i) }}>
              <div className="grave-stone">
                <p className="grave-epitaph">{g.risen === true ? 'Risen' : 'Here lies'}</p>
                <p className="grave-year">
                  <span>{g.year}</span>
                  <span className="grave-morse" aria-hidden="true">
                    {g.morse}
                  </span>
                </p>
                <h3 className="h4 grave-title">{g.title}</h3>
                <p className="grave-span">{g.span}</p>
                <p className="grave-body">{g.body}</p>
              </div>
              <div className="grave-mound" aria-hidden="true" />
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

function Ritual() {
  const [ref, shown] = useReveal<HTMLOListElement>(0.4);
  return (
    <ol ref={ref} className={`ritual${shown ? ' is-shown' : ''}`}>
      {STEPS.map((s, i) => (
        <li key={s.title} className="ritual-step" style={{ ['--i' as string]: String(i) }}>
          <Candle className="ritual-candle" height={88} />
          <span className="step-num" aria-hidden="true">
            {String(i + 1).padStart(2, '0')}
          </span>
          <h3 className="h4">{s.title}</h3>
          <p>{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

export default function Landing() {
  const { view, play, stop } = usePlayer();
  const keyed = useHauntKeyDown();
  const [answered, setAnswered] = useState(false);

  const knock = async (): Promise<void> => {
    if (view.playing) stop();
    swell();
    try {
      navigator.vibrate?.([60, 200, 60]);
    } catch {
      // Vibration is optional.
    }
    await knockTwice();
    setAnswered(true);
    void play('<YES>');
  };

  return (
    <Layout title="Knock Twice" sky="moon">
      <section className="hero hero-scene" aria-labelledby="hero-title">
        <Bats className="hero-bats" />
        <div className="hero-copy">
          <p className="eyebrow eyebrow-glow">Kiroween 2026 &middot; A seance for the senses</p>
          <h1 id="hero-title" className="display hero-title">
            <span className="sr-only">Knock twice if you can hear me.</span>
            <span className="hero-title-gothic" aria-hidden="true">
              {TITLE_A.split('').map((c, i) => (
                <span key={i} className="spirit-letter" style={{ ['--i' as string]: String(i) }}>
                  {c === ' ' ? '\u00A0' : c}
                </span>
              ))}
            </span>
            <em aria-hidden="true">if you can hear me.</em>
          </h1>
          <p className="lede">
            Knock Twice turns any phone into a telegraph key and a pulse of touch, so a deafblind person can hold a real two-way
            conversation with anyone. Speech goes in. Morse comes out as vibration. Taps come back as a voice.
          </p>
          <div className="cta-row">
            <Link to="/tour" className="btn btn-primary btn-large">
              Take the 60 second tour
            </Link>
            <Link to="/tutorial" className="btn btn-ghost btn-large">
              Learn to knock
            </Link>
          </div>
          <ul className="proof">
            <li>Works offline</li>
            <li>No account</li>
            <li>Free and open source</li>
          </ul>
        </div>
        <HauntedSkyline keyed={keyed} className="hero-skyline" />
        <a className="hero-scroll" href="#table-title" aria-label="Scroll to the seance table">
          <span aria-hidden="true">&#x2022; &#x2022;</span>
        </a>
      </section>

      <section className="section table" aria-labelledby="table-title">
        <div className="table-grid">
          <div className="table-copy">
            <p className="eyebrow">Try it now</p>
            <h2 id="table-title" className="h2">
              Knock on <em>the door</em>
            </h2>
            <p className="section-lede">
              Knock twice and the spirits answer YES in Morse. You feel it as vibration on Android, hear it as a soft tone on every
              device, and watch the planchette spell it on the board. The window of the house on the hill keys the same code.
            </p>
            <div className="stage-actions">
              <button type="button" className="btn btn-primary knock-door" onClick={() => void knock()}>
                <span className="knock-door-icon" aria-hidden="true">
                  &#x2022;&#x2022;
                </span>
                Knock on the door
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => (view.playing ? stop() : void play('KNOCK TWICE'))}>
                {view.playing ? 'Stop' : 'Feel "knock twice"'}
              </button>
              <span className="muted small stage-status" aria-live="polite">
                {view.playing
                  ? `Keying ${view.printed.replace(/[<>]/g, '').toLowerCase()}`
                  : answered
                    ? 'You knocked twice. The spirits answered YES.'
                    : 'Vibration on Android, tone everywhere.'}
              </span>
            </div>
          </div>
          <div className="hero-stage">
            <Ectoplasm className="hero-ecto" density={26} />
            <SeanceTable view={view} />
          </div>
        </div>
      </section>

      <section className="section who" aria-labelledby="who-title">
        <header className="section-head">
          <p className="eyebrow">Who it is for</p>
          <h2 id="who-title" className="h2">
            Who sits at <em>the table</em>
          </h2>
          <p className="section-lede">One person reads by touch. The other just talks. Knock Twice carries the words both ways.</p>
        </header>
        <ul className="who-list">
          {PEOPLE.map((p) => (
            <li key={p.title} className="who-item">
              <span className="who-morse" aria-hidden="true">
                {p.glyph}
              </span>
              <h3 className="h4 who-title">{p.title}</h3>
              <p className="who-body">{p.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="section ages" aria-labelledby="ages-title">
        <header className="section-head">
          <p className="eyebrow">A resurrection</p>
          <h2 id="ages-title" className="h2">
            Here lies the telegraph. <em>Until tonight.</em>
          </h2>
          <p className="section-lede">Four ages of the knock, from the first wire to the one in your pocket.</p>
        </header>
        <Graves />
      </section>

      <section className="section how" aria-labelledby="how-title">
        <header className="section-head">
          <p className="eyebrow">How the seance works</p>
          <h2 id="how-title" className="h2">
            One conversation, <em>two senses</em>
          </h2>
          <p className="section-lede">Four candles, lit in order. Each one is a step of the conversation.</p>
        </header>
        <Ritual />
      </section>

      <section className="section words" aria-labelledby="words-title">
        <header className="section-head">
          <p className="eyebrow">Ghost ink</p>
          <h2 id="words-title" className="h2">
            Words the spirits <em>taught us</em>
          </h2>
          <p className="section-lede">
            Spelling costs a tapper seconds per letter. These seven whole words each take one pattern. Hold up the lantern to read them.
          </p>
        </header>
        <LanternWall />
      </section>

      <section className="section modes" aria-labelledby="modes-title">
        <header className="section-head">
          <p className="eyebrow">Choose a sitting</p>
          <h2 id="modes-title" className="h2">
            Draw a <em>card</em>
          </h2>
          <p className="section-lede">Six ways to sit at the table. Every one works on a phone.</p>
        </header>
        <ul className="tarot-grid">
          {CARDS.map((c) => (
            <li key={c.to} className={`tarot${c.feature === true ? ' tarot-feature' : ''}`}>
              <div className="tarot-face">
                <p className="tarot-numeral" aria-hidden="true">
                  {c.numeral}
                </p>
                <TarotEmblem kind={c.emblem} className="tarot-art" />
                <p className="tarot-arcana" aria-hidden="true">
                  {c.arcana}
                </p>
                <h3 className="h3 tarot-title">{c.title}</h3>
                <p className="tarot-body">
                  <span className="tarot-body-long">{c.body}</span>
                  <span className="tarot-body-short">{c.short}</span>
                </p>
                <Link to={c.to} className={`btn ${c.feature === true ? 'btn-primary' : 'btn-ghost'} tarot-cta`}>
                  {c.cta}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="section principles trust" aria-labelledby="principles-title">
        <header className="section-head">
          <p className="eyebrow">Six protective charms</p>
          <h2 id="principles-title" className="h2">
            Built to be <em>trusted</em>
          </h2>
        </header>
        <dl className="charm-grid">
          {CHARMS.map((c) => (
            <div key={c.title} className="charm">
              <dt>
                <span className="charm-glyph" aria-hidden="true">
                  {c.glyph}
                </span>
                {c.title}
              </dt>
              <dd>{c.body}</dd>
            </div>
          ))}
        </dl>
        <div className="trust-foot">
          <CapabilityPanel level={3} />
          <section className="kiro-strip" aria-labelledby="kiro-title">
            <h3 id="kiro-title" className="kiro-title">
              Built with Kiro
            </h3>
            <p className="kiro-text">
              Knock Twice was built spec first: EARS requirements became property tests, steering files held the rules, and hooks
              reran the property tests on every save. An adversarial reviewer agent found 9 issues in its first round, one of them a
              privacy bug, and a Kiro Crew night watch ran overnight.
            </p>
            <ul className="kiro-links">
              {KIRO_LINKS.map((l) => (
                <li key={l.href}>
                  <a href={l.href} rel="noopener noreferrer" className="kiro-link">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </section>
    </Layout>
  );
}
