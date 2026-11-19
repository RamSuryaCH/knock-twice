import CapabilityPanel from '../components/CapabilityPanel';
import Layout from '../components/Layout';
import { Link } from '../lib/router';
import { usePlayer } from '../output/player';
import Apparatus from '../visuals/Apparatus';
import Ectoplasm from '../visuals/Ectoplasm';

const AGES: ReadonlyArray<{ year: string; morse: string; title: string; body: string }> = [
  {
    year: '1844',
    morse: '.---- ---.. ....- ....-',
    title: 'The wire learns to speak',
    body: 'On 24 May 1844 Samuel Morse keyed "What hath God wrought" from Washington to Baltimore. For the first time a thought crossed a country faster than a horse.',
  },
  {
    year: '1848',
    morse: '.---- ---.. ....- ---..',
    title: 'The spirits learn to knock',
    body: 'Four years later in Hydesville, New York, the Fox sisters asked the dead to answer in raps. The seance was born. Margaret Fox later admitted the knocks were their own. The spirits were a hoax. The need to be heard was real.',
  },
  {
    year: '2013',
    morse: '..--- ----- .---- ...--',
    title: 'The last telegram',
    body: 'On 14 July 2013 India sent its final telegram, closing a service that had carried births, deaths and exam results for 163 years. Queues formed at counters to send one last message home.',
  },
  {
    year: '2026',
    morse: '..--- ----- ..--- -....',
    title: 'The knock comes back',
    body: 'Knock Twice raises the telegraph from the dead for the people who never stopped needing it. Some deafblind people already talk in Morse tapped on a palm. Now the palm can be a phone, and the other person can be anywhere.',
  },
];

const STEPS: ReadonlyArray<{ title: string; body: string; glyph: string }> = [
  { title: 'Speak', body: 'A friend talks or types. Speech recognition hears English and Hindi.', glyph: 'M' },
  { title: 'Shorten', body: 'Long sentences become telegram style, so "Are you okay?" is felt as "R U OK?" in half the time.', glyph: 'S' },
  { title: 'Feel', body: 'The phone pulses each letter in Morse: short and long, at a speed the reader chooses.', glyph: 'F' },
  { title: 'Knock back', body: 'The reader taps anywhere on the screen. The app learns their rhythm and speaks the reply aloud.', glyph: 'K' },
];

export default function Landing() {
  const { view, play, stop } = usePlayer();
  return (
    <Layout title="Knock Twice">
      <section className="hero" aria-labelledby="hero-title">
        <Ectoplasm className="hero-ecto" />
        <div className="hero-copy">
          <p className="eyebrow eyebrow-glow">A seance for the senses</p>
          <h1 id="hero-title" className="display">
            Knock twice <em>if you can hear me.</em>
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
        <div className="hero-stage">
          <Apparatus view={view} idleText="KNOCK TWICE" tapeLabel="TELEGRAM" />
          <div className="stage-actions">
            <button type="button" className="btn btn-ghost btn-small" onClick={() => (view.playing ? stop() : void play('KNOCK TWICE'))}>
              {view.playing ? 'Stop' : 'Feel "knock twice"'}
            </button>
            <span className="muted small" aria-live="polite">
              {view.playing ? `Keying ${view.printed.toLowerCase()}` : 'Vibration on Android, tone everywhere.'}
            </span>
          </div>
        </div>
      </section>

      <section className="section ages" aria-labelledby="ages-title">
        <header className="section-head">
          <p className="eyebrow">A resurrection</p>
          <h2 id="ages-title" className="h2">
            Four ages of the <em>knock</em>
          </h2>
        </header>
        <ol className="ages-list">
          {AGES.map((a) => (
            <li key={a.year} className="age-card">
              <p className="age-year">
                <span>{a.year}</span>
                <span className="age-morse" aria-hidden="true">
                  {a.morse}
                </span>
              </p>
              <h3 className="h4">{a.title}</h3>
              <p>{a.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="section how" aria-labelledby="how-title">
        <header className="section-head">
          <p className="eyebrow">How the seance works</p>
          <h2 id="how-title" className="h2">
            One conversation, <em>two senses</em>
          </h2>
        </header>
        <ol className="steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="step">
              <span className="step-num" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <h3 className="h4">{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="section modes" aria-labelledby="modes-title">
        <header className="section-head">
          <p className="eyebrow">Choose a sitting</p>
          <h2 id="modes-title" className="h2">
            Start <em>anywhere</em>
          </h2>
        </header>
        <ul className="mode-grid">
          <li className="mode-card mode-feature">
            <h3 className="h3">Judge tour</h3>
            <p>The whole two-way loop in under a minute on one laptop. Press Space to knock, or let the spirits do it for you.</p>
            <Link to="/tour" className="btn btn-primary">
              Begin the tour
            </Link>
          </li>
          <li className="mode-card">
            <h3 className="h3">Learn</h3>
            <p>Feel E and T, then SOS, then a word, then your first reply. Five short lessons.</p>
            <Link to="/tutorial" className="btn btn-ghost">
              Start lessons
            </Link>
          </li>
          <li className="mode-card">
            <h3 className="h3">Face to face</h3>
            <p>One phone on the table. The top half listens to the speaker, the bottom half is a key for the reader.</p>
            <Link to="/face" className="btn btn-ghost">
              Sit together
            </Link>
          </li>
          <li className="mode-card">
            <h3 className="h3">Pair two devices</h3>
            <p>A carer on a laptop, the reader on a phone in their pocket. Join with a six letter code or a QR scan.</p>
            <Link to="/pair" className="btn btn-ghost">
              Pair now
            </Link>
          </li>
        </ul>
      </section>

      <section className="section principles" aria-labelledby="principles-title">
        <header className="section-head">
          <p className="eyebrow">Built to be trusted</p>
          <h2 id="principles-title" className="h2">
            Quiet <em>promises</em>
          </h2>
        </header>
        <dl className="principle-grid">
          <div>
            <dt>Touch first</dt>
            <dd>Every screen can be used without sight or hearing. The tap pad is the whole screen, and every action has a key.</dd>
          </div>
          <div>
            <dt>Learns your hand</dt>
            <dd>No speed setting needed for tapping. The decoder learns a slow beginner and a fast veteran from their first letters.</dd>
          </div>
          <div>
            <dt>Offline by default</dt>
            <dd>Lessons, face-to-face talk and the Morse engine all run on the phone. Only pairing needs a connection.</dd>
          </div>
          <div>
            <dt>Private</dt>
            <dd>No accounts and no tracking. Paired rooms live in memory for an hour and are gone when both people leave.</dd>
          </div>
          <div>
            <dt>Safe light</dt>
            <dd>Flash mode never blinks more than three times a second, the WCAG limit for photosensitive seizures.</dd>
          </div>
          <div>
            <dt>Cheap phones welcome</dt>
            <dd>A web app, not a store download. It runs on any recent Android phone and in any modern browser.</dd>
          </div>
        </dl>
      </section>

      <section className="section" aria-label="Device check">
        <CapabilityPanel />
      </section>
    </Layout>
  );
}
