import { useId, useState, type FormEvent, type ReactNode } from 'react';
import CapabilityPanel from '../components/CapabilityPanel';
import Layout from '../components/Layout';
import {
  DEFAULT_QUICK_PHRASES,
  resetSettings,
  SPEECH_LANGS,
  updateSettings,
  useSettings,
  type AppSettings,
} from '../lib/settings';
import { usePlayer } from '../output/player';

function Switch({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  const id = useId();
  const descId = useId();
  return (
    <div className="setting-row">
      <label className="switch" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={description !== undefined ? descId : undefined}
        />
        <span className="switch-track" aria-hidden="true" />
        <span>{label}</span>
      </label>
      {description !== undefined && (
        <p id={descId} className="field-hint">
          {description}
        </p>
      )}
    </div>
  );
}

function Range({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  description,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (v: number) => void;
  description?: string;
}) {
  const id = useId();
  const descId = useId();
  return (
    <div className="setting-row">
      <div className="range-head">
        <label htmlFor={id} className="field-label">
          {label}
        </label>
        <output htmlFor={id} className="range-value">
          {value} {unit}
        </output>
      </div>
      <input
        id={id}
        type="range"
        className="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-describedby={description !== undefined ? descId : undefined}
        aria-valuetext={`${value} ${unit}`}
      />
      {description !== undefined && (
        <p id={descId} className="field-hint">
          {description}
        </p>
      )}
    </div>
  );
}

function Choice<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; hint?: string }>;
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="setting-row choice">
      <legend className="field-label">{legend}</legend>
      <div className="choice-options">
        {options.map((o) => (
          <label key={o.value} className={`choice-option${value === o.value ? ' is-checked' : ''}`}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span className="choice-label">{o.label}</span>
            {o.hint !== undefined && <span className="choice-hint">{o.hint}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Group({ title, children, id }: { title: string; children: ReactNode; id: string }) {
  return (
    <section className="card settings-group" aria-labelledby={id}>
      <h2 id={id} className="h3">
        {title}
      </h2>
      {children}
    </section>
  );
}

const LANG_NAMES: Record<(typeof SPEECH_LANGS)[number], string> = {
  'en-IN': 'English (India)',
  'en-US': 'English (US)',
  'hi-IN': 'Hindi (India)',
};

export default function Settings() {
  const s = useSettings();
  const set = (patch: Partial<AppSettings>): void => updateSettings(patch);
  const { view, play, stop } = usePlayer();
  const [phrase, setPhrase] = useState('');
  const [confirmFlash, setConfirmFlash] = useState(false);
  const phraseId = useId();

  const addPhrase = (e: FormEvent): void => {
    e.preventDefault();
    const p = phrase.trim();
    if (p === '' || s.quickPhrases.includes(p) || s.quickPhrases.length >= 12) return;
    set({ quickPhrases: [...s.quickPhrases, p.slice(0, 80)] });
    setPhrase('');
  };

  return (
    <Layout title="Settings">
      <div className="page page-settings">
        <header className="page-head">
          <p className="eyebrow">Settings</p>
          <h1 className="h1">
            Tune the <em>apparatus</em>
          </h1>
          <p className="lede-small">Saved on this device only. In a paired room, speed and output choices are shared with the other person.</p>
        </header>

        <div className="settings-grid">
          <Group title="Speed" id="g-speed">
            <Range
              label="Letter speed"
              value={s.wpm}
              min={5}
              max={40}
              unit="WPM"
              onChange={(wpm) => set({ wpm })}
              description="How fast each letter is keyed. 12 is a calm pace for beginners."
            />
            <Switch
              checked={s.farnsworth}
              onChange={(farnsworth) => set({ farnsworth })}
              label="Extra space between letters (Farnsworth)"
              description="Letters keep their crisp shape, with longer pauses to think in between."
            />
            {s.farnsworth && (
              <Range
                label="Overall pace"
                value={Math.min(s.farnsworthWpm, s.wpm)}
                min={3}
                max={s.wpm}
                unit="WPM"
                onChange={(farnsworthWpm) => set({ farnsworthWpm })}
              />
            )}
            <button type="button" className="btn" onClick={() => (view.playing ? stop() : void play('PARIS'))}>
              {view.playing ? 'Stop' : 'Feel a sample: PARIS'}
            </button>
          </Group>

          <Group title="Output" id="g-output">
            <Switch checked={s.haptics} onChange={(haptics) => set({ haptics })} label="Vibration" description="Long and short pulses. Android browsers only." />
            <Choice
              legend="Pulse weight"
              value={s.pulseWeight}
              onChange={(pulseWeight) => set({ pulseWeight })}
              options={[
                { value: 'light', label: 'Light', hint: 'Shorter buzz' },
                { value: 'standard', label: 'Standard', hint: 'Exact timing' },
                { value: 'strong', label: 'Strong', hint: 'Longer buzz for less sensitive skin' },
              ]}
            />
            <Switch checked={s.audio} onChange={(audio) => set({ audio })} label="Tone" description="A soft synthesized sine tone, for low hearing or bone-conduction headsets." />
            {s.audio && (
              <>
                <Range label="Tone pitch" value={s.toneHz} min={500} max={800} step={10} unit="Hz" onChange={(toneHz) => set({ toneHz })} />
                <Range
                  label="Tone volume"
                  value={Math.round(s.volume * 100)}
                  min={5}
                  max={100}
                  step={5}
                  unit="%"
                  onChange={(v) => set({ volume: v / 100 })}
                />
              </>
            )}
            <Switch
              checked={s.flash && s.flashAcknowledged}
              onChange={(flash) => {
                if (flash && !s.flashAcknowledged) setConfirmFlash(true);
                else set({ flash });
              }}
              label="Light flashes"
              description="The whole screen glows for each dot and dash. Never more than three flashes per second."
            />
            {confirmFlash && (
              <div className="alert alert-warn" role="alertdialog" aria-labelledby="flash-warn-title" aria-describedby="flash-warn-body">
                <h3 id="flash-warn-title" className="h4">
                  Before turning on flashes
                </h3>
                <p id="flash-warn-body">
                  Flashing light can trigger seizures in people with photosensitive epilepsy. Knock Twice caps flashes at three per second and
                  merges faster ones into a steady glow, but please do not enable this if flashing light affects you.
                </p>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-primary btn-small"
                    onClick={() => {
                      set({ flash: true, flashAcknowledged: true });
                      setConfirmFlash(false);
                    }}
                  >
                    I understand, turn on
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmFlash(false)}>
                    Keep off
                  </button>
                </div>
              </div>
            )}
          </Group>

          <Group title="Words" id="g-words">
            <Choice
              legend="Telegram style"
              value={s.compression}
              onChange={(compression) => set({ compression })}
              options={[
                { value: 'off', label: 'Off', hint: 'Every word as said' },
                { value: 'standard', label: 'Shorten', hint: 'PLS, THX, U, R' },
                { value: 'telegraphese', label: 'Telegram', hint: 'Also drops a, an, the' },
              ]}
            />
            <Switch checked={s.qCodes} onChange={(qCodes) => set({ qCodes })} label="Radio Q-codes" description="For experienced operators: QRT for stop sending, QSL for received." />
            <Switch checked={s.speakReplies} onChange={(speakReplies) => set({ speakReplies })} label="Speak tapped replies aloud" />
            <div className="setting-row">
              <label className="field-label" htmlFor={`${phraseId}-lang`}>
                Speech language
              </label>
              <select
                id={`${phraseId}-lang`}
                className="input"
                value={s.speechLang}
                onChange={(e) => set({ speechLang: e.target.value as (typeof SPEECH_LANGS)[number] })}
              >
                {SPEECH_LANGS.map((l) => (
                  <option key={l} value={l}>
                    {LANG_NAMES[l]}
                  </option>
                ))}
              </select>
            </div>
          </Group>

          <Group title="Quick phrases" id="g-phrases">
            <p className="field-hint">One press sends these. Up to twelve.</p>
            <ul className="phrase-edit">
              {s.quickPhrases.map((p) => (
                <li key={p}>
                  <span>{p}</span>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => set({ quickPhrases: s.quickPhrases.filter((x) => x !== p) })}>
                    Remove<span className="sr-only"> {p}</span>
                  </button>
                </li>
              ))}
            </ul>
            <form className="phrase-add" onSubmit={addPhrase}>
              <label htmlFor={phraseId} className="field-label">
                New phrase
              </label>
              <div className="composer-input-row">
                <input id={phraseId} className="input" value={phrase} maxLength={80} onChange={(e) => setPhrase(e.target.value)} placeholder="Your tea is ready" />
                <button type="submit" className="btn" disabled={phrase.trim() === '' || s.quickPhrases.length >= 12}>
                  Add
                </button>
              </div>
            </form>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => set({ quickPhrases: [...DEFAULT_QUICK_PHRASES] })}>
              Restore default phrases
            </button>
          </Group>

          <Group title="Display" id="g-display">
            <Choice
              legend="Theme"
              value={s.theme}
              onChange={(theme) => set({ theme })}
              options={[
                { value: 'seance', label: 'Kiroween night' },
                { value: 'contrast', label: 'High contrast' },
              ]}
            />
            <Choice
              legend="Motion"
              value={s.motion}
              onChange={(motion) => set({ motion })}
              options={[
                { value: 'system', label: 'Follow device' },
                { value: 'reduce', label: 'Reduce' },
                { value: 'full', label: 'Full' },
              ]}
            />
            <Switch checked={s.largeText} onChange={(largeText) => set({ largeText })} label="Larger text" />
          </Group>

          <div className="settings-side">
            <CapabilityPanel />
            <button type="button" className="btn btn-ghost" onClick={resetSettings}>
              Reset all settings
            </button>
          </div>
        </div>
      </div>
    </Layout>
  );
}
