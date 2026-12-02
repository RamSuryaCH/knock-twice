import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import App from '../src/App';
import { matchPath, setServerLocation } from '../src/lib/router';
import { DEFAULT_APP_SETTINGS, parseSettings, protocolSettings, timingFor } from '../src/lib/settings';
import { readerDelivery, readerFocus, relayUnreachable } from '../src/screens/Room';
import { deliveryLabel } from '../src/components/Thread';
import { IDLE_VIEW, reduce, type PlayerView } from '../src/output/player';
import { Scheduler, type PlaybackEvent } from '../src/output/Scheduler';
import { FakeClock } from './fake-clock';
import { SettingsPatchSchema } from '@knock-twice/protocol';

function render(path: string): string {
  setServerLocation(path);
  return renderToString(<App />);
}

describe('screens (server-rendered markup)', () => {
  const routes: Array<[string, RegExp]> = [
    ['/', /Knock twice/],
    ['/tutorial', /Learn to/],
    ['/tour', /The whole loop/],
    ['/face', /Face to face/],
    ['/pair', /Pair across/],
    ['/settings', /Tune the/],
    ['/join/ABC234', /Join room/],
    ['/telegram', /Send a haunted/],
    ['/hunt', /Ghost hunt/],
    ['/no/such/page', /The spirits say/],
  ];

  for (const [path, heading] of routes) {
    it(`${path} has landmarks, a skip link and one h1`, () => {
      const html = render(path);
      expect(html).toMatch(heading);
      expect(html).toContain('href="#main"');
      expect(html).toContain('<main id="main"');
      expect(html).toContain('<nav aria-label="Main"');
      expect(html.match(/<h1[\s>]/g)?.length).toBe(1);
    });
  }

  it('marks the current page in the navigation', () => {
    expect(render('/settings')).toMatch(/aria-current="page"[^>]*>Settings</);
  });

  it('every form control on the settings screen has a label', () => {
    const html = render('/settings');
    const ids = [...html.matchAll(/<(?:input|select|textarea)[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(5);
    for (const id of ids) {
      const labelled = html.includes(`for="${id}"`) || new RegExp(`<label[^>]*>(?:(?!</label>).)*id="${id}"`).test(html);
      expect(labelled, `control ${id} has a label`).toBe(true);
    }
  });

  it('the tap pad is a keyboard operable button with instructions', () => {
    const html = render('/face');
    expect(html).toMatch(/class="tappad-surface" role="button" tabindex="0"/);
    expect(html).toContain('Press Space or Enter for each dot or dash');
    expect(html).toContain('aria-live="polite"');
  });

  it('decorative art is hidden from assistive technology', () => {
    const html = render('/');
    expect(html).toMatch(/class="apparatus[^"]*" aria-hidden="true"/);
    expect(html).toMatch(/<canvas class="ectoplasm[^"]*" aria-hidden="true"/);
  });

  it('an invalid room code shows a helpful error instead of connecting', () => {
    expect(render('/room/!!?role=tapper')).toContain('That code looks wrong');
  });
});

describe('router and settings', () => {
  it('matches params', () => {
    expect(matchPath('/room/:code', '/room/ABC234')).toEqual({ code: 'ABC234' });
    expect(matchPath('/room/:code', '/room')).toBeNull();
    expect(matchPath('/room/:code', '/room/%E0%A4%A')).toBeNull();
  });

  it('repairs corrupted stored settings field by field', () => {
    const s = parseSettings({ wpm: 999, haptics: 'yes', theme: 'contrast', quickPhrases: ['Hi', '', 'x'.repeat(200)] });
    expect(s.wpm).toBe(DEFAULT_APP_SETTINGS.wpm);
    expect(s.haptics).toBe(true);
    expect(s.theme).toBe('contrast');
    expect(parseSettings('garbage').quickPhrases.length).toBeGreaterThan(0);
    expect(parseSettings(null).flash).toBe(false);
  });

  it('shares only protocol-valid settings with the peer', () => {
    const patch = protocolSettings({ ...DEFAULT_APP_SETTINGS, wpm: 20, farnsworth: true, farnsworthWpm: 10 });
    expect(SettingsPatchSchema.safeParse(patch).success).toBe(true);
    expect(patch.farnsworthWpm).toBe(10);
    expect(timingFor({ wpm: 12, farnsworth: true, farnsworthWpm: 15 })).toEqual({ wpm: 12 });
  });

  it("previews with the reader's delivery settings, which the relay applies", () => {
    expect(readerDelivery(null)).toEqual({ compression: 'standard', qCodes: false, wpm: 12 });
    expect(readerDelivery({ compression: 'telegraphese', qCodes: true, wpm: 8 })).toEqual({
      compression: 'telegraphese',
      qCodes: true,
      wpm: 8,
    });
    expect(readerDelivery({ compression: 'off' }).compression).toBe('off');
  });

  it('labels our messages by what happened to them', () => {
    expect(deliveryLabel({ from: 'speaker' })).toBeNull();
    expect(deliveryLabel({ from: 'speaker', acked: false })).toBe('Sending');
    expect(deliveryLabel({ from: 'speaker', acked: true })).toBe('Delivered');
    expect(deliveryLabel({ from: 'speaker', acked: true, delivery: 'waiting' })).toBe('Waiting for the reader');
    expect(deliveryLabel({ from: 'speaker', acked: true, delivery: 'expired' })).toBe('Not delivered: the reader was away too long');
    expect(deliveryLabel({ from: 'speaker', acked: true, delivery: 'unknown' })).toBe('Delivery unknown: you were away too long');
    expect(deliveryLabel({ from: 'tapper', acked: true, delivery: 'waiting' })).toBe('Waiting for the speaker');
  });

  it("the reader's screen and replay follow the message being felt, not the newest arrival", () => {
    const clock = new FakeClock();
    const scheduler = new Scheduler(clock, []);
    let view: PlayerView = IDLE_VIEW;
    const starts: string[] = [];
    const onEvent = (e: PlaybackEvent): void => {
      view = reduce(view, e);
      if (e.type === 'start') starts.push(e.plan.normalized);
    };
    const options = { timing: { wpm: 20 }, channels: [], onEvent };
    expect(readerFocus(view)).toBeNull();
    void scheduler.enqueue('hello', options);
    void scheduler.enqueue('SOS', options);
    void scheduler.enqueue('YES', options);
    clock.advance(100);
    expect(readerFocus(view)).toEqual({ label: 'Now feeling', text: 'HELLO' });
    // "Feel it again" replays what the screen shows, once.
    const focus = readerFocus(view);
    if (focus !== null) scheduler.play(focus.text, options);
    clock.advance(60_000);
    expect(starts).toEqual(['HELLO', 'HELLO', 'SOS', 'YES']);
    expect(readerFocus(view)).toEqual({ label: 'Last felt', text: 'YES' });
  });
});

describe('relay reachability', () => {
  it('says the relay is unreachable only before a room code was ever issued', () => {
    expect(relayUnreachable({ code: null, status: 'connecting', attempt: 0 })).toBe(false);
    expect(relayUnreachable({ code: null, status: 'reconnecting', attempt: 1 })).toBe(false);
    expect(relayUnreachable({ code: null, status: 'reconnecting', attempt: 2 })).toBe(true);
    expect(relayUnreachable({ code: null, status: 'failed', attempt: 12 })).toBe(true);
    // A room that existed and dropped is a reconnect, not a missing relay.
    expect(relayUnreachable({ code: 'K7QW3M', status: 'reconnecting', attempt: 5 })).toBe(false);
    expect(relayUnreachable({ code: 'K7QW3M', status: 'joined', attempt: 0 })).toBe(false);
  });
});
