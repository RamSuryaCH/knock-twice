import { describe, expect, it } from 'vitest';
import { MORSE_TABLE } from '@knock-twice/morse-core';
import { TapController, type TapEvent, type TapState } from '../src/input/TapController';
import { FakeClock } from './fake-clock';

function setup(initialWpm = 12) {
  const clock = new FakeClock();
  const events: TapEvent[] = [];
  let state: TapState | null = null;
  const tap = new TapController({ clock, initialWpm, onEvent: (e) => events.push(e), onChange: (s) => (state = s) });
  const key = (code: string, unit: number): void => {
    [...code].forEach((el, i) => {
      if (i > 0) clock.advance(unit);
      tap.down();
      clock.advance(el === '.' ? unit : 3 * unit);
      tap.up();
    });
  };
  const word = (text: string, unit: number): void => {
    [...text].forEach((ch, i) => {
      if (i > 0) clock.advance(3 * unit);
      key(MORSE_TABLE[ch] as string, unit);
    });
  };
  return { clock, tap, events, key, word, state: () => state as TapState | null };
}

describe('TapController', () => {
  it('times presses from input event timestamps, so a late event does not stretch a dot', () => {
    const { clock, tap } = setup();
    clock.advance(10_000);
    // A 90 ms press whose release event is handled 400 ms late by a busy page.
    const pressedAt = clock.now();
    tap.down(pressedAt);
    clock.advance(490);
    tap.up(undefined, pressedAt + 90);
    clock.advance(1500);
    expect(tap.state.draft.trim()).toBe('E');
  });

  it('ignores timestamps from the future or far in the past', () => {
    const { clock, tap } = setup();
    clock.advance(10_000);
    tap.down(clock.now() + 5000);
    clock.advance(90);
    tap.up(undefined, -50_000);
    clock.advance(1500);
    expect(tap.state.draft.trim()).toBe('E');
  });

  it('decodes SOS from simulated presses and sends on a long hold', () => {
    const { clock, tap, events, word } = setup();
    word('SOS', 100);
    clock.advance(700);
    expect(tap.state.draft.trim()).toBe('SOS');
    tap.down();
    clock.advance(1500);
    expect(events.some((e) => e.type === 'armed')).toBe(true);
    tap.up();
    const send = events.find((e) => e.type === 'send');
    expect(send).toEqual({ type: 'send', text: 'SOS', wpm: expect.any(Number) });
    expect(tap.state.draft).toBe('');
  });

  it('learns a fast tapper (25 WPM) without settings', () => {
    const { clock, tap, events, word } = setup(10);
    word('PARIS', 48);
    clock.advance(400);
    tap.send();
    const send = events.find((e) => e.type === 'send');
    expect(send?.type === 'send' && send.text).toBe('PARIS');
    expect(send?.type === 'send' && Math.round(send.wpm)).toBeGreaterThanOrEqual(22);
  });

  it('emits one symbol event per press, for haptic ticks', () => {
    const { clock, events, key } = setup();
    key('-.-', 100);
    clock.advance(500);
    expect(events.filter((e) => e.type === 'symbol').map((e) => e.type === 'symbol' && e.symbol)).toEqual(['dash', 'dot', 'dash']);
    expect(events.some((e) => e.type === 'letter' && e.char === 'K')).toBe(true);
  });

  it('a swipe is never counted as a tap', () => {
    const { clock, tap, events } = setup();
    tap.down();
    clock.advance(120);
    tap.up('erase');
    expect(events.filter((e) => e.type === 'symbol')).toHaveLength(0);
    expect(events.some((e) => e.type === 'erase')).toBe(true);
  });

  it('swipe right accepts the top prediction for the current word', () => {
    const { clock, tap, word } = setup();
    word('WAT', 100);
    clock.advance(300);
    expect(tap.state.predictions[0]).toBe('WATER');
    tap.down();
    clock.advance(80);
    tap.up('accept');
    expect(tap.state.draft).toBe('WATER ');
  });

  it('swipe left erases the last character', () => {
    const { clock, tap, word } = setup();
    word('HI', 100);
    clock.advance(500);
    tap.erase();
    expect(tap.state.draft).toBe('H');
  });

  it('holding the key does not commit a word gap', () => {
    const { clock, tap, word } = setup();
    word('E', 100);
    tap.down();
    clock.advance(1000);
    expect(tap.state.pressed).toBe(true);
    expect(tap.state.draft).not.toMatch(/ $/);
    tap.cancelPress();
  });
});
