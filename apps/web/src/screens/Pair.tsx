import { useId, useState, type FormEvent } from 'react';
import { normalizeRoomCode, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, type Role } from '@knock-twice/protocol';
import Layout from '../components/Layout';
import { navigate } from '../lib/router';
import '../styles/screens.css';

/**
 * Clean what was typed or pasted into the join code field: uppercase, keep
 * only characters a room code can contain, and stop at the code length. So
 * " k7q w3m " and "k7q-w3m" both become "K7QW3M".
 */
export function cleanCodeInput(raw: string): string {
  let out = '';
  for (const ch of raw.toUpperCase()) {
    if (out.length >= ROOM_CODE_LENGTH) break;
    if (ROOM_CODE_ALPHABET.includes(ch)) out += ch;
  }
  return out;
}

function RolePicker({ value, onChange, name, legend }: { value: Role; onChange: (r: Role) => void; name: string; legend: string }) {
  return (
    <fieldset className="role-picker">
      <legend className="field-label">{legend}</legend>
      <label className={`role-option${value === 'speaker' ? ' is-checked' : ''}`}>
        <input type="radio" name={name} value="speaker" checked={value === 'speaker'} onChange={() => onChange('speaker')} />
        <span className="role-title">Speaker</span>
        <span className="role-desc">I talk or type. I can see or hear.</span>
      </label>
      <label className={`role-option${value === 'tapper' ? ' is-checked' : ''}`}>
        <input type="radio" name={name} value="tapper" checked={value === 'tapper'} onChange={() => onChange('tapper')} />
        <span className="role-title">Reader</span>
        <span className="role-desc">I feel messages and knock replies.</span>
      </label>
    </fieldset>
  );
}

export function JoinForm({ initialCode = '', initialRole = 'tapper' }: { initialCode?: string; initialRole?: Role }) {
  const [code, setCode] = useState(initialCode);
  const [role, setRole] = useState<Role>(initialRole);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const normalized = normalizeRoomCode(code);
    if (normalized === null) {
      setError(`A room code is ${ROOM_CODE_LENGTH} letters and numbers, like K7QW3M. It never uses I, O, 0 or 1.`);
      return;
    }
    navigate(`/room/${normalized}?role=${role}`);
  };

  return (
    <form className="card pair-card" onSubmit={submit} noValidate>
      <h2 className="h3">Join a room</h2>
      <label htmlFor={inputId} className="field-label">
        Room code
      </label>
      <input
        id={inputId}
        className="input input-code"
        value={code}
        onChange={(e) => {
          setCode(cleanCodeInput(e.target.value));
          setError(null);
        }}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        inputMode="text"
        maxLength={24}
        placeholder="K7QW3M"
        aria-invalid={error !== null}
        aria-describedby={error !== null ? errorId : undefined}
      />
      {error !== null && (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      )}
      <RolePicker value={role} onChange={setRole} name="join-role" legend="I am the" />
      <button type="submit" className="btn btn-primary">
        Join room
      </button>
    </form>
  );
}

export default function Pair() {
  const [role, setRole] = useState<Role>('speaker');
  return (
    <Layout title="Pair devices">
      <div className="page page-pair">
        <header className="page-head">
          <p className="eyebrow">Two devices</p>
          <h1 className="h1">
            Pair across <em>the distance</em>
          </h1>
          <p className="lede-small">
            One person speaks on a laptop or phone, the other feels on their own phone. Start a room on one device, then scan the code or
            type it on the other.
          </p>
        </header>
        <div className="pair-grid">
          <div className="card pair-card">
            <h2 className="h3">Start a room</h2>
            <p className="muted">You will get a six letter code and a QR code to share.</p>
            <RolePicker value={role} onChange={setRole} name="create-role" legend="I am the" />
            <button type="button" className="btn btn-primary" onClick={() => navigate(`/room/new?role=${role}`)}>
              Start a room
            </button>
          </div>
          <JoinForm />
        </div>
      </div>
    </Layout>
  );
}

export function Join({ code }: { code: string }) {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const role: Role = params.get('role') === 'speaker' ? 'speaker' : 'tapper';
  return (
    <Layout title="Join a room">
      <div className="page page-pair">
        <header className="page-head">
          <p className="eyebrow">You were invited</p>
          <h1 className="h1">
            Join room <em className="code-display">{normalizeRoomCode(code) ?? code.toUpperCase()}</em>
          </h1>
          <p className="lede-small">Check the code matches the one on the other screen, choose your seat, and join.</p>
        </header>
        <div className="pair-grid pair-grid-single">
          <JoinForm initialCode={normalizeRoomCode(code) ?? ''} initialRole={role} />
        </div>
      </div>
    </Layout>
  );
}
