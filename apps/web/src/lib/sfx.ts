/**
 * Synthesized sound effects. Nothing is sampled: a door knock is a short
 * low-passed noise burst over a falling sine thump, made live with Web Audio.
 * Every function is a no-op when Web Audio is missing.
 */

interface Ctx {
  ctx: AudioContext;
  out: GainNode;
}

let shared: Ctx | null = null;

function audio(): Ctx | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (Ctor === undefined) return null;
  if (shared === null) {
    const ctx = new Ctor();
    const out = ctx.createGain();
    out.gain.value = 0.9;
    out.connect(ctx.destination);
    shared = { ctx, out };
  }
  if (shared.ctx.state === 'suspended') void shared.ctx.resume();
  return shared;
}

function knockAt(a: Ctx, when: number, strength: number): void {
  const { ctx, out } = a;
  // Body of the door: a sine that drops from 150 Hz to 60 Hz.
  const thump = ctx.createOscillator();
  const thumpGain = ctx.createGain();
  thump.type = 'sine';
  thump.frequency.setValueAtTime(150, when);
  thump.frequency.exponentialRampToValueAtTime(60, when + 0.12);
  thumpGain.gain.setValueAtTime(0.0001, when);
  thumpGain.gain.exponentialRampToValueAtTime(0.9 * strength, when + 0.004);
  thumpGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.2);
  thump.connect(thumpGain).connect(out);
  thump.start(when);
  thump.stop(when + 0.22);

  // Knuckle on wood: 40 ms of noise through a low-pass.
  const len = Math.ceil(ctx.sampleRate * 0.05);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 1848;
  for (let i = 0; i < len; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = ((seed / 0x100000000) * 2 - 1) * (1 - i / len) ** 2;
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 900;
  lp.Q.value = 0.8;
  const noiseGain = ctx.createGain();
  noiseGain.gain.value = 0.55 * strength;
  noise.connect(lp).connect(noiseGain).connect(out);
  noise.start(when);
}

/** Two knocks on a wooden door, 260 ms apart. Resolves when they are done. */
export function knockTwice(): Promise<void> {
  const a = audio();
  if (a !== null) {
    const t = a.ctx.currentTime + 0.02;
    knockAt(a, t, 1);
    knockAt(a, t + 0.26, 0.85);
  }
  return new Promise((resolve) => setTimeout(resolve, 700));
}
