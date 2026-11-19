import { describe, expect, it } from 'vitest';
import { chooseVersion, encodeQr, maskApplies, qrPath, reedSolomon } from '../src/lib/qr';

describe('QR encoder', () => {
  it('Reed-Solomon matches the ISO 18004 worked example (1-M "01234567")', () => {
    const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
    expect(reedSolomon(data, 10)).toEqual([0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
  });

  it('picks the smallest version for level M byte mode', () => {
    expect(chooseVersion(14)).toBe(1);
    expect(chooseVersion(15)).toBe(2);
    expect(chooseVersion(42)).toBe(3);
    expect(chooseVersion(213)).toBe(10);
    expect(chooseVersion(214)).toBeNull();
  });

  it('draws finder, timing and dark-module patterns', () => {
    const code = encodeQr('https://knock-twice.example/join/ABC234');
    const n = code.size;
    expect(n).toBe(code.version * 4 + 17);
    const m = code.modules;
    for (const [ox, oy] of [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ] as const) {
      for (let i = 0; i < 7; i += 1) {
        expect(m[oy]?.[ox + i]).toBe(true);
        expect(m[oy + 6]?.[ox + i]).toBe(true);
      }
      expect(m[oy + 3]?.[ox + 3]).toBe(true);
      expect(m[oy + 1]?.[ox + 1]).toBe(false);
    }
    for (let i = 8; i < n - 8; i += 1) {
      expect(m[6]?.[i]).toBe(i % 2 === 0);
      expect(m[i]?.[6]).toBe(i % 2 === 0);
    }
    expect(m[n - 8]?.[8]).toBe(true);
  });

  it('is deterministic and honors a forced mask', () => {
    const a = encodeQr('KNOCK TWICE');
    const b = encodeQr('KNOCK TWICE');
    expect(a).toEqual(b);
    for (let mask = 0; mask < 8; mask += 1) expect(encodeQr('KNOCK TWICE', { mask }).mask).toBe(mask);
    expect(() => maskApplies(8, 0, 0)).toThrow(RangeError);
  });

  it('encodes UTF-8 (Hindi) and rejects oversize input', () => {
    expect(encodeQr('नमस्ते').version).toBe(2);
    expect(() => encodeQr('x'.repeat(300))).toThrow(RangeError);
  });

  it('renders an SVG path of horizontal runs', () => {
    const path = qrPath(encodeQr('A'), 4);
    expect(path.startsWith('M4 4h7v1h-7z')).toBe(true);
  });
});
