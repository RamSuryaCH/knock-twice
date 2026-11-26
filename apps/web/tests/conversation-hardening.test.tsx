import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { isRoomCode, ROOM_CODE_LENGTH } from '@knock-twice/protocol';
import App from '../src/App';
import Thread, { type ThreadItem } from '../src/components/Thread';
import { setServerLocation } from '../src/lib/router';
import { cleanCodeInput } from '../src/screens/Pair';

describe('join code input', () => {
  it('cleans pasted lowercase and spaced codes', () => {
    expect(cleanCodeInput(' k7q w3m ')).toBe('K7QW3M');
    expect(cleanCodeInput('k7q-w3m')).toBe('K7QW3M');
    expect(cleanCodeInput('K7QW3M\n')).toBe('K7QW3M');
    expect(isRoomCode(cleanCodeInput(' k7q w3m '))).toBe(true);
  });

  it('drops characters a room code never uses and stops at the code length', () => {
    // I, O, 0 and 1 are not in the alphabet.
    expect(cleanCodeInput('IO01')).toBe('');
    expect(cleanCodeInput('k7qw3mxyz')).toBe('K7QW3M');
    expect(cleanCodeInput('abcdefghjk').length).toBe(ROOM_CODE_LENGTH);
  });

  it('keeps a partial code while typing', () => {
    expect(cleanCodeInput('')).toBe('');
    expect(cleanCodeInput('k7')).toBe('K7');
  });
});

describe('thread with worst-case messages', () => {
  const at = Date.UTC(2026, 10, 19, 21, 42);
  const long = 'Your train leaves from platform nine at a quarter past seven. '.repeat(5).trim();
  const items: ThreadItem[] = [
    { id: 'a', from: 'speaker', at, text: long, acked: true, delivery: 'expired' },
    { id: 'b', from: 'speaker', at, text: 'https://example.com/a-very-long-path-without-any-breaks-at-all', acked: false },
    { id: 'c', from: 'speaker', at, text: 'मैं आपसे कल मिलूँगा', acked: true, delivery: 'unknown' },
    { id: 'd', from: 'speaker', at, text: 'ARE YOU WARM', original: 'Are you warm enough in there?', acked: true, delivery: 'waiting' },
    { id: 'e', from: 'tapper', at, text: 'YES' },
  ];

  it('shows every delivery label, both wordings, and escapes nothing away', () => {
    const html = renderToString(<Thread items={items} me="speaker" />);
    expect(html).toContain('Not delivered: the reader was away too long');
    expect(html).toContain('Sending');
    expect(html).toContain('Delivery unknown: you were away too long');
    expect(html).toContain('Waiting for the reader');
    expect(html).toContain('ARE YOU WARM');
    expect(html).toContain('Are you warm enough in there?');
    expect(html).toContain('मैं आपसे कल मिलूँगा');
    expect(html).toContain('role="log"');
  });

  it('renders a long conversation in full', () => {
    const many: ThreadItem[] = Array.from({ length: 50 }, (_, i) => ({ id: `m${i}`, from: i % 2 === 0 ? 'speaker' : 'tapper', at, text: `message ${i}` }));
    const html = renderToString(<Thread items={many} me="both" />);
    expect(html.match(/<li /g)?.length).toBe(50);
  });
});

describe('face to face on a phone', () => {
  it("offers a way to reach the reader's key from the top of the screen", () => {
    setServerLocation('/face');
    const html = renderToString(<App />);
    const jump = html.indexOf("Go to the reader&#x27;s key");
    expect(jump).toBeGreaterThan(-1);
    expect(jump).toBeLessThan(html.indexOf('class="composer"'));
    expect(html).toContain('f2f-jump');
  });
});
