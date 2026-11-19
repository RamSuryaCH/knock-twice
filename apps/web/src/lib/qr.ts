/**
 * A small, dependency-free QR Code encoder (ISO/IEC 18004), enough for the
 * pairing link: byte mode, error correction level M, versions 1 to 10
 * (up to 213 bytes). Written in-house so pairing works offline and the
 * bundle stays small. Cross-checked module by module against the `qrcode`
 * npm package for every mask pattern (see tests/qr.test.ts for invariants).
 */

export interface QrCode {
  version: number;
  size: number;
  mask: number;
  /** modules[row][col], true = dark. */
  modules: boolean[][];
}

interface BlockSpec {
  ecPerBlock: number;
  groups: ReadonlyArray<readonly [count: number, dataCodewords: number]>;
}

// Error correction level M, versions 1..10.
const LEVEL_M: readonly BlockSpec[] = [
  { ecPerBlock: 10, groups: [[1, 16]] },
  { ecPerBlock: 16, groups: [[1, 28]] },
  { ecPerBlock: 26, groups: [[1, 44]] },
  { ecPerBlock: 18, groups: [[2, 32]] },
  { ecPerBlock: 24, groups: [[2, 43]] },
  { ecPerBlock: 16, groups: [[4, 27]] },
  { ecPerBlock: 18, groups: [[4, 31]] },
  { ecPerBlock: 22, groups: [[2, 38], [2, 39]] },
  { ecPerBlock: 22, groups: [[3, 36], [2, 37]] },
  { ecPerBlock: 26, groups: [[4, 43], [1, 44]] },
];

const ALIGNMENT: readonly (readonly number[])[] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

export const QR_MAX_VERSION = LEVEL_M.length;
const LEVEL_M_FORMAT_BITS = 0;

function dataCapacity(version: number): number {
  const spec = LEVEL_M[version - 1] as BlockSpec;
  return spec.groups.reduce((sum, [count, data]) => sum + count * data, 0);
}

function countBits(version: number): number {
  return version <= 9 ? 8 : 16;
}

export function utf8Bytes(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

/** Smallest version that fits `byteLength` bytes, or null if too long. */
export function chooseVersion(byteLength: number): number | null {
  for (let v = 1; v <= QR_MAX_VERSION; v += 1) {
    if (4 + countBits(v) + 8 * byteLength <= dataCapacity(v) * 8) return v;
  }
  return null;
}

// ---- Reed-Solomon over GF(256), primitive polynomial 0x11D ----

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255] as number;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[(LOG[a] as number) + (LOG[b] as number)] as number;
}

function generator(degree: number): number[] {
  // Coefficients from highest power down, leading 1 omitted.
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] = (next[j] as number) ^ (poly[j] as number);
      next[j + 1] = (next[j + 1] as number) ^ gfMul(poly[j] as number, EXP[i] as number);
    }
    poly = next;
  }
  return poly.slice(1);
}

export function reedSolomon(data: readonly number[], degree: number): number[] {
  const gen = generator(degree);
  const rem = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ (rem.shift() as number);
    rem.push(0);
    for (let i = 0; i < degree; i += 1) rem[i] = (rem[i] as number) ^ gfMul(gen[i] as number, factor);
  }
  return rem;
}

// ---- Data codewords ----

function dataCodewords(bytes: readonly number[], version: number): number[] {
  const bits: number[] = [];
  const push = (value: number, length: number): void => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, countBits(version));
  for (const b of bytes) push(b, 8);
  const capacityBits = dataCapacity(version) * 8;
  push(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | (bits[i + j] as number);
    codewords.push(byte);
  }
  for (let pad = 0xec; codewords.length < dataCapacity(version); pad = pad === 0xec ? 0x11 : 0xec) codewords.push(pad);
  return codewords;
}

function interleave(data: readonly number[], version: number): number[] {
  const spec = LEVEL_M[version - 1] as BlockSpec;
  const blocks: number[][] = [];
  let offset = 0;
  for (const [count, size] of spec.groups) {
    for (let i = 0; i < count; i += 1) {
      blocks.push(data.slice(offset, offset + size));
      offset += size;
    }
  }
  const ec = blocks.map((b) => reedSolomon(b, spec.ecPerBlock));
  const out: number[] = [];
  const maxData = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < maxData; i += 1) for (const b of blocks) if (i < b.length) out.push(b[i] as number);
  for (let i = 0; i < spec.ecPerBlock; i += 1) for (const e of ec) out.push(e[i] as number);
  return out;
}

// ---- Matrix ----

class Matrix {
  readonly size: number;
  readonly dark: boolean[][];
  readonly reserved: boolean[][];

  constructor(readonly version: number) {
    this.size = version * 4 + 17;
    this.dark = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    this.reserved = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
  }

  set(x: number, y: number, dark: boolean): void {
    (this.dark[y] as boolean[])[x] = dark;
    (this.reserved[y] as boolean[])[x] = true;
  }

  isReserved(x: number, y: number): boolean {
    return (this.reserved[y] as boolean[])[x] as boolean;
  }
}

function drawFunctionPatterns(m: Matrix): void {
  const n = m.size;
  for (let i = 0; i < n; i += 1) {
    m.set(6, i, i % 2 === 0);
    m.set(i, 6, i % 2 === 0);
  }
  const finder = (cx: number, cy: number): void => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        m.set(x, y, d !== 2 && d !== 4);
      }
    }
  };
  finder(3, 3);
  finder(n - 4, 3);
  finder(3, n - 4);

  const align = ALIGNMENT[m.version - 1] as readonly number[];
  const last = align.length - 1;
  for (let i = 0; i < align.length; i += 1) {
    for (let j = 0; j < align.length; j += 1) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      const cx = align[i] as number;
      const cy = align[j] as number;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) m.set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  // Reserve format areas now (real bits are drawn after masking).
  drawFormatBits(m, 0);
  drawVersionBits(m);
}

function formatBits(mask: number): number {
  const data = (LEVEL_M_FORMAT_BITS << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

function drawFormatBits(m: Matrix, mask: number): void {
  const bits = formatBits(mask);
  const bit = (i: number): boolean => ((bits >>> i) & 1) !== 0;
  const n = m.size;
  for (let i = 0; i <= 5; i += 1) m.set(8, i, bit(i));
  m.set(8, 7, bit(6));
  m.set(8, 8, bit(7));
  m.set(7, 8, bit(8));
  for (let i = 9; i < 15; i += 1) m.set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i += 1) m.set(n - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i += 1) m.set(8, n - 15 + i, bit(i));
  m.set(8, n - 8, true);
}

function drawVersionBits(m: Matrix): void {
  if (m.version < 7) return;
  let rem = m.version;
  for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  const bits = (m.version << 12) | rem;
  for (let i = 0; i < 18; i += 1) {
    const dark = ((bits >>> i) & 1) !== 0;
    const a = m.size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    m.set(a, b, dark);
    m.set(b, a, dark);
  }
}

function drawCodewords(m: Matrix, codewords: readonly number[]): void {
  const n = m.size;
  let i = 0;
  const totalBits = codewords.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? n - 1 - vert : vert;
        if (m.isReserved(x, y)) continue;
        if (i < totalBits) {
          (m.dark[y] as boolean[])[x] = (((codewords[i >>> 3] as number) >>> (7 - (i & 7))) & 1) !== 0;
          i += 1;
        }
      }
    }
  }
}

export function maskApplies(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    case 7:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      throw new RangeError(`mask must be 0-7, got ${mask}`);
  }
}

function applyMask(m: Matrix, mask: number): void {
  for (let y = 0; y < m.size; y += 1) {
    for (let x = 0; x < m.size; x += 1) {
      if (!m.isReserved(x, y) && maskApplies(mask, x, y)) {
        const row = m.dark[y] as boolean[];
        row[x] = !row[x];
      }
    }
  }
}

/** Standard penalty score (rules N1 to N4); lower is better. */
export function penalty(modules: readonly (readonly boolean[])[]): number {
  const n = modules.length;
  const at = (x: number, y: number): boolean => (modules[y] as readonly boolean[])[x] as boolean;
  let score = 0;
  const lines = (get: (i: number, j: number) => boolean): void => {
    for (let i = 0; i < n; i += 1) {
      let run = 1;
      for (let j = 1; j <= n; j += 1) {
        if (j < n && get(i, j) === get(i, j - 1)) run += 1;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      // Finder-like 1:1:3:1:1 with 4 light modules on either side.
      for (let j = 0; j + 6 < n; j += 1) {
        const p = [1, 0, 1, 1, 1, 0, 1].every((v, k) => get(i, j + k) === (v === 1));
        if (!p) continue;
        const lightBefore = [1, 2, 3, 4].every((k) => j - k < 0 || !get(i, j - k));
        const lightAfter = [7, 8, 9, 10].every((k) => j + k >= n || !get(i, j + k));
        if (lightBefore || lightAfter) score += 40;
      }
    }
  };
  lines((i, j) => at(j, i));
  lines((i, j) => at(i, j));
  for (let y = 0; y + 1 < n; y += 1) {
    for (let x = 0; x + 1 < n; x += 1) {
      const c = at(x, y);
      if (c === at(x + 1, y) && c === at(x, y + 1) && c === at(x + 1, y + 1)) score += 3;
    }
  }
  let darkCount = 0;
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) if (at(x, y)) darkCount += 1;
  const percent = (darkCount * 100) / (n * n);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

export interface QrOptions {
  /** Force a mask pattern 0-7 instead of choosing the lowest penalty. */
  mask?: number;
}

/** Encode text (UTF-8, byte mode, level M). Throws RangeError when too long. */
export function encodeQr(text: string, options: QrOptions = {}): QrCode {
  const bytes = utf8Bytes(text);
  const version = chooseVersion(bytes.length);
  if (version === null) throw new RangeError(`text is too long for a version ${QR_MAX_VERSION} QR code`);
  const codewords = interleave(dataCodewords(bytes, version), version);

  const build = (mask: number): Matrix => {
    const m = new Matrix(version);
    drawFunctionPatterns(m);
    drawCodewords(m, codewords);
    applyMask(m, mask);
    drawFormatBits(m, mask);
    return m;
  };

  let best: Matrix;
  let bestMask: number;
  if (options.mask !== undefined) {
    best = build(options.mask);
    bestMask = options.mask;
  } else {
    best = build(0);
    bestMask = 0;
    let bestScore = penalty(best.dark);
    for (let mask = 1; mask < 8; mask += 1) {
      const candidate = build(mask);
      const score = penalty(candidate.dark);
      if (score < bestScore) {
        best = candidate;
        bestMask = mask;
        bestScore = score;
      }
    }
  }
  return { version, size: best.size, mask: bestMask, modules: best.dark };
}

/** SVG path data for the dark modules (1 unit per module, quiet zone not included). */
export function qrPath(code: QrCode, offset = 0): string {
  const parts: string[] = [];
  code.modules.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < row.length && row[x]) x += 1;
      parts.push(`M${start + offset} ${y + offset}h${x - start}v1h${start - x}z`);
    }
  });
  return parts.join('');
}
