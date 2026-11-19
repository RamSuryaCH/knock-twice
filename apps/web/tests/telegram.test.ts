import fc from 'fast-check';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { isSupportedCharacter } from '@knock-twice/morse-core';
import { setServerLocation } from '../src/lib/router';
import {
  MAX_ENCODED_LENGTH,
  MAX_FROM_CHARS,
  MAX_MESSAGE_CHARS,
  decodeTelegram,
  encodeTelegram,
  fromBase64Url,
  hasTelegramParam,
  isEncodableText,
  parseTelegramHash,
  prepareTelegram,
  sanitizeText,
  telegramHash,
  telegramUrl,
  toBase64Url,
} from '../src/lib/telegram';
import Telegram from '../src/screens/Telegram';

const RUNS = { numRuns: 200 };

function payload(value: unknown): string {
  return toBase64Url(JSON.stringify(value));
}

describe('telegram sanitizing', () => {
  it('uppercases and keeps encodable characters', () => {
    expect(sanitizeText('Are you okay?')).toEqual({ text: 'ARE YOU OKAY?', removed: [] });
  });

  it('strips unsupported characters and lists each once', () => {
    const r = sanitizeText('hi ~ there ~ #1');
    expect(isEncodableText(r.text)).toBe(true);
    expect(r.removed).toContain('~');
    expect(r.removed.filter((c) => c === '~')).toHaveLength(1);
  });

  it('strips prosign brackets so a link cannot inject a prosign', () => {
    const r = sanitizeText('<SOS> help');
    expect(r.text).not.toContain('<');
    expect(r.text).not.toContain('>');
  });

  it('collapses whitespace and trims', () => {
    expect(sanitizeText('  a \n\t b  ').text).toBe('A B');
  });
});

describe('prepareTelegram', () => {
  it('shortens to telegram style when asked', () => {
    const p = prepareTelegram('Are you okay?', { shorten: true });
    expect(p.telegram.text.length).toBeLessThan('ARE YOU OKAY?'.length);
    expect(p.shortened).toBe(true);
    expect(p.original).toBe('ARE YOU OKAY?');
  });

  it('leaves the text alone when not shortening', () => {
    const p = prepareTelegram('Are you okay?', { shorten: false });
    expect(p.telegram.text).toBe('ARE YOU OKAY?');
    expect(p.shortened).toBe(false);
  });

  it('caps message and signature lengths', () => {
    const p = prepareTelegram('a'.repeat(500), { from: 'b'.repeat(500) });
    expect(p.telegram.text.length).toBe(MAX_MESSAGE_CHARS);
    expect(p.telegram.from?.length).toBe(MAX_FROM_CHARS);
  });

  it('drops an empty signature and reports removed characters from both fields', () => {
    const p = prepareTelegram('hi ~', { from: '  ^ ' });
    expect(p.telegram).toEqual({ text: 'HI' });
    expect(p.removed).toEqual(expect.arrayContaining(['~', '^']));
  });
});

describe('telegram links', () => {
  it('builds the documented hash and URL', () => {
    const t = { text: 'R U OK?', from: 'MAA' };
    const m = encodeTelegram(t);
    expect(m).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(JSON.parse(fromBase64Url(m) ?? '')).toEqual({ v: 1, t: 'R U OK?', f: 'MAA' });
    expect(telegramHash(t)).toBe(`#m=${m}`);
    expect(telegramUrl('https://example.org/', t)).toBe(`https://example.org/telegram#m=${m}`);
  });

  it('round trips UTF-8 through base64url', () => {
    const s = 'Hydesville 1848, naman, \u0928\u092e\u0938\u094d\u0924\u0947';
    expect(fromBase64Url(toBase64Url(s))).toBe(s);
  });

  it('reads telegrams from a hash', () => {
    const hash = telegramHash({ text: 'YES' });
    expect(parseTelegramHash(hash)).toEqual({ kind: 'telegram', telegram: { text: 'YES' } });
    expect(parseTelegramHash(hash.slice(1))).toEqual({ kind: 'telegram', telegram: { text: 'YES' } });
  });

  it('treats a hash with no payload as the composer', () => {
    expect(parseTelegramHash('')).toEqual({ kind: 'none' });
    expect(parseTelegramHash('#')).toEqual({ kind: 'none' });
    expect(parseTelegramHash('#main')).toEqual({ kind: 'none' });
    expect(hasTelegramParam('#main')).toBe(false);
    expect(hasTelegramParam('#m=')).toBe(true);
  });

  it('rejects damaged or hostile payloads', () => {
    const bad = [
      '#m=',
      '#m=%%%',
      '#m=not base64!',
      '#m=a',
      `#m=${toBase64Url('not json')}`,
      `#m=${payload(null)}`,
      `#m=${payload([1, 2])}`,
      `#m=${payload({ v: 2, t: 'HI' })}`,
      `#m=${payload({ v: 1 })}`,
      `#m=${payload({ v: 1, t: '' })}`,
      `#m=${payload({ v: 1, t: 42 })}`,
      `#m=${payload({ v: 1, t: 'x'.repeat(161) })}`,
      `#m=${payload({ v: 1, t: 'HI', f: 'x'.repeat(41) })}`,
      `#m=${payload({ v: 1, t: 'HI', f: 7 })}`,
      `#m=${payload({ v: 1, t: '~~~ ^^^' })}`,
      `#m=${'A'.repeat(MAX_ENCODED_LENGTH + 4)}`,
    ];
    for (const hash of bad) expect(parseTelegramHash(hash), hash).toEqual({ kind: 'invalid' });
  });

  it('rejects invalid UTF-8 bytes', () => {
    expect(fromBase64Url('_w')).toBeNull(); // 0xff
  });

  it('sanitizes markup out of a hostile link', () => {
    const r = decodeTelegram(payload({ v: 1, t: '<img src=x onerror=alert(1)>', f: '<script>' }));
    expect(r).not.toBeNull();
    expect(r?.text).not.toMatch(/[<>]/);
    expect(r?.from ?? '').not.toMatch(/[<>]/);
  });

  it('accepts the looser link limits (160 and 40)', () => {
    const r = decodeTelegram(payload({ v: 1, t: 'E'.repeat(160), f: 'T'.repeat(40) }));
    expect(r).toEqual({ text: 'E'.repeat(160), from: 'T'.repeat(40) });
  });
});

describe('telegram properties', () => {
  const anyText = fc.string({ unit: 'grapheme', maxLength: 140 });

  it('encode then decode round trips any valid message', () => {
    fc.assert(
      fc.property(anyText, fc.string({ maxLength: 40 }), fc.boolean(), (text, from, shorten) => {
        const { telegram } = prepareTelegram(text, { from, shorten });
        fc.pre(telegram.text !== '');
        expect(decodeTelegram(encodeTelegram(telegram))).toEqual(telegram);
        expect(parseTelegramHash(telegramHash(telegram))).toEqual({ kind: 'telegram', telegram });
      }),
      RUNS,
    );
  });

  it('decoding never throws for arbitrary strings', () => {
    const hashy = fc.oneof(
      fc.string({ unit: 'binary', maxLength: 300 }),
      fc.string({ unit: fc.constantFrom(...'ABCxyz019-_=+/%#&m'), maxLength: 300 }),
      fc.string({ maxLength: 300 }).map((s) => `#m=${s}`),
    );
    fc.assert(
      fc.property(hashy, (s) => {
        expect(() => parseTelegramHash(s)).not.toThrow();
        expect(() => decodeTelegram(s)).not.toThrow();
        expect(() => fromBase64Url(s)).not.toThrow();
      }),
      RUNS,
    );
  });

  it('decoded text only contains encodable characters', () => {
    const raw = fc.record(
      { v: fc.constant(1), t: fc.string({ unit: 'binary', minLength: 1, maxLength: 160 }), f: fc.string({ unit: 'binary', maxLength: 40 }) },
      { requiredKeys: ['v', 't'] },
    );
    fc.assert(
      fc.property(raw, (value) => {
        const r = decodeTelegram(payload(value));
        if (r === null) return;
        for (const ch of r.text + (r.from ?? '')) expect(ch === ' ' || isSupportedCharacter(ch), `char ${ch}`).toBe(true);
        expect(r.text).not.toBe('');
      }),
      RUNS,
    );
  });

  it('sanitizing is idempotent', () => {
    fc.assert(
      fc.property(anyText, (s) => {
        const once = sanitizeText(s).text;
        expect(sanitizeText(once)).toEqual({ text: once, removed: [] });
      }),
      RUNS,
    );
  });
});

describe('Telegram screen (server-rendered markup)', () => {
  const g = globalThis as { window?: unknown };
  afterEach(() => {
    delete g.window;
  });

  function render(hash?: string): string {
    setServerLocation('/telegram');
    if (hash !== undefined) g.window = { location: { hash, pathname: '/telegram', search: '' } };
    return renderToString(createElement(Telegram));
  }

  it('compose view has landmarks, one h1 and labelled controls', () => {
    const html = render();
    expect(html).toContain('<main id="main"');
    expect(html).toContain('href="#main"');
    expect(html.match(/<h1[\s>]/g)?.length).toBe(1);
    expect(html).toMatch(/<h1[^>]*>Send a haunted <em>telegram<\/em><\/h1>/);
    const textarea = /<textarea[^>]*\sid="([^"]+)"/.exec(html);
    expect(textarea).not.toBeNull();
    expect(html).toContain(`for="${textarea?.[1]}"`);
    expect(html).toMatch(/<label[^>]*>Your message<\/label>/);
    const ids = [...html.matchAll(/<(?:input|select|textarea)[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
    for (const id of ids) expect(html.includes(`for="${id}"`), `control ${id} has a label`).toBe(true);
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('Feel it first');
    expect(html).toContain('Seal the telegram');
    expect(html).toContain('role="switch"');
    expect(html).not.toContain('dangerouslySetInnerHTML');
  });

  it('receive view shows a sealed envelope with a real button', () => {
    const html = render(telegramHash({ text: 'R U OK?', from: 'MAA' }));
    expect(html.match(/<h1[\s>]/g)?.length).toBe(1);
    expect(html).toMatch(/A telegram from <em>beyond<\/em>/);
    expect(html).toMatch(/<button type="button"[^>]*>Break the seal<\/button>/);
    expect(html).toMatch(/class="tg-envelope[^"]*" [^>]*aria-hidden="true"/);
    expect(html).toContain('role="status"');
  });

  it('a damaged link crumbles to dust with a way back', () => {
    const html = render('#m=%%%');
    expect(html.match(/<h1[\s>]/g)?.length).toBe(1);
    expect(html).toMatch(/crumbled to dust/);
    expect(html).toContain('href="/telegram"');
  });

  it('hostile link text is escaped, never rendered as markup', () => {
    const html = render(`#m=${payload({ v: 1, t: 'hi <b>there</b>' })}`);
    expect(html).not.toContain('<b>');
  });
});
