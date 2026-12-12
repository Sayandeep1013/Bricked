// Share codes for levels (GAME_PLAN §25): 'BRK1-' + base64url of packed bits and a checksum.
// Holds the name, par, map, legend and bridge start states. Solution, decoys and caption are left out.
//
// Bits: version 8 · name (byte count 7, then UTF-8) · par 8 · width-1 5 · height-1 5
//   · bridges: count 4, then each id and whether it starts in
//   · legend: count 5, then each character 8, type 2 and its data
//   · cells: 1 bit for "same as the last cell" (0), else (1) a palette index
import { type BeamMode, type LegendEntry, type LevelDef, type Link, parseLevel } from './level';

const PREFIX = 'BRK1-';
const VERSION = 1;
/** Characters with a fixed meaning. Changing this list breaks every code already shared: bump VERSION. */
const PLAIN = '.#SGgci';
const MODES: readonly BeamMode[] = ['open', 'close', 'toggle'];
const TYPES = ['bridge', 'soft', 'firm', 'split'] as const;
const MAX_SIDE = 32;
const MAX_NAME = 24;

// ---------------------------------------------------------------------------------------------------
// Bytes to text and back, with a checksum so a mistyped code is refused instead of opening a broken level.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function checksum(bytes: Uint8Array, length: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return (h ^ (h >>> 24)) & 0xffffff;
}

/** Bytes plus a 24-bit checksum, as base64url. */
export function seal(data: Uint8Array): string {
  const sum = checksum(data, data.length);
  const bytes = new Uint8Array(data.length + 3);
  bytes.set(data);
  bytes.set([sum >> 16, (sum >> 8) & 255, sum & 255], data.length);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const left = bytes.length - i;
    const v = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += ALPHABET[v >> 18] + ALPHABET[(v >> 12) & 63];
    if (left > 1) out += ALPHABET[(v >> 6) & 63];
    if (left > 2) out += ALPHABET[v & 63];
  }
  return out;
}

/** The bytes inside a sealed text, or null if anything about it is off. */
export function unseal(text: string): Uint8Array | null {
  const size = Math.floor((text.length * 6) / 8);
  if (text.length % 4 === 1 || size < 3) return null;
  const bytes = new Uint8Array(size);
  let acc = 0, bits = 0, n = 0;
  for (const ch of text) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return null;
    acc = ((acc << 6) | v) & 0xffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; bytes[n++] = (acc >> bits) & 255; }
  }
  if (acc & ((1 << bits) - 1)) return null; // the spare bits at the end are always written as 0
  const body = size - 3;
  const sum = (bytes[body] << 16) | (bytes[body + 1] << 8) | bytes[body + 2];
  return checksum(bytes, body) === sum ? bytes.slice(0, body) : null;
}

// ---------------------------------------------------------------------------------------------------

class BitWriter {
  private bits: number[] = [];
  put(value: number, width: number) {
    if (!Number.isInteger(value) || value < 0 || value >= 2 ** width) throw new Error(`can't encode ${value} in ${width} bits`);
    for (let i = width - 1; i >= 0; i--) this.bits.push((value >> i) & 1);
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.bits.length / 8));
    this.bits.forEach((b, i) => { out[i >> 3] |= b << (7 - (i & 7)); });
    return out;
  }
}

class BitReader {
  private at = 0;
  private data: Uint8Array;
  constructor(data: Uint8Array) { this.data = data; }
  get(width: number): number {
    let v = 0;
    for (let i = 0; i < width; i++, this.at++) {
      if (this.at >= this.data.length * 8) throw new Error('code too short');
      v = (v << 1) | ((this.data[this.at >> 3] >> (7 - (this.at & 7))) & 1);
    }
    return v;
  }
}

const cleanName = (name: string) => [...name.replace(/\p{Cc}/gu, ' ').trim()].slice(0, MAX_NAME).join('');
const indexBits = (n: number) => Math.ceil(Math.log2(n));

/** The share code of a valid level. Throws if the level can't be parsed or is larger than 32 × 32. */
export function encodeLevel(def: LevelDef): string {
  const L = parseLevel(def); // a code must never hold something that won't open again
  if (L.W > MAX_SIDE || L.H > MAX_SIDE) throw new Error(`level too big to share: ${L.W} × ${L.H}`);
  const out = new BitWriter();
  const char = (ch: string) => out.put(ch.length === 1 ? ch.charCodeAt(0) : -1, 8);

  out.put(VERSION, 8);
  const name = new TextEncoder().encode(cleanName(def.name));
  out.put(name.length, 7);
  name.forEach((b) => out.put(b, 8));
  out.put(Math.max(0, Math.min(255, Math.round(def.par) || 0)), 8);
  out.put(L.W - 1, 5);
  out.put(L.H - 1, 5);

  const ids = L.beamIds;
  out.put(ids.length, 4);
  for (const id of ids) {
    out.put(id.length, 4);
    for (let i = 0; i < id.length; i++) char(id[i]);
    out.put(def.bridges![id] ? 1 : 0, 1);
  }

  const legend = Object.entries(def.legend ?? {});
  out.put(legend.length, 5);
  for (const [ch, e] of legend) {
    char(ch);
    out.put(TYPES.indexOf(e.type), 2);
    if (e.type === 'bridge') out.put(ids.indexOf(e.id), 4);
    else if (e.type === 'split') e.to.flat().forEach((v) => out.put(v, 5));
    else {
      out.put(e.links.length, 4);
      for (const l of e.links) { out.put(ids.indexOf(l.bridge), 4); out.put(MODES.indexOf(l.mode), 2); }
    }
  }

  const palette = [...PLAIN, ...legend.map(([ch]) => ch)];
  const width = indexBits(palette.length);
  let last = 0;
  for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
    const ch = def.map[y][x] ?? '.';
    const i = palette.indexOf(ch === ' ' ? '.' : ch);
    out.put(i === last ? 0 : 1, 1);
    if (i !== last) out.put(i, width);
    last = i;
  }
  return PREFIX + seal(out.bytes());
}

/**
 * The level in a code, or null. Also accepts a whole link ending in one (`…/#play=BRK1-…`) and stray
 * line breaks. `solution` is '' and `shortest` 0: run the solver before relying on `par`.
 */
export function decodeLevel(code: string): LevelDef | null {
  try {
    const text = /BRK1-([\w-]+)$/.exec(code.replace(/\s+/g, ''))?.[1];
    const data = text ? unseal(text) : null;
    if (!data) return null;
    const bits = new BitReader(data);
    const char = () => String.fromCharCode(bits.get(8));
    const times = <T>(n: number, read: () => T): T[] => Array.from({ length: n }, () => read());

    if (bits.get(8) !== VERSION) return null;
    const nameBytes = times(bits.get(7), () => bits.get(8));
    const name = cleanName(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(nameBytes)));
    const par = bits.get(8);
    const W = bits.get(5) + 1, H = bits.get(5) + 1;

    const bridges = times(bits.get(4), (): [string, boolean] => [times(bits.get(4), char).join(''), bits.get(1) === 1]);
    const bridge = () => {
      const i = bits.get(4);
      if (i >= bridges.length) throw new Error('no such bridge');
      return bridges[i][0];
    };
    const mode = () => {
      const i = bits.get(2);
      if (i >= MODES.length) throw new Error('no such link mode');
      return MODES[i];
    };
    const legend = times(bits.get(5), (): [string, LegendEntry] => {
      const ch = char(), type = TYPES[bits.get(2)];
      if (type === 'bridge') return [ch, { type, id: bridge() }];
      if (type === 'split') return [ch, { type, to: [[bits.get(5), bits.get(5)], [bits.get(5), bits.get(5)]] }];
      return [ch, { type, links: times(bits.get(4), (): Link => ({ bridge: bridge(), mode: mode() })) }];
    });

    const palette = [...PLAIN, ...legend.map(([ch]) => ch)];
    const width = indexBits(palette.length);
    let last = 0;
    const map = times(H, () => times(W, () => {
      if (bits.get(1)) last = bits.get(width);
      if (last >= palette.length) throw new Error('no such tile');
      return palette[last];
    }).join(''));

    const def: LevelDef = {
      id: 'custom', name, map, par, solution: '', shortest: 0,
      ...(legend.length ? { legend: Object.fromEntries(legend) } : {}),
      ...(bridges.length ? { bridges: Object.fromEntries(bridges) } : {}),
    };
    parseLevel(def);
    return def;
  } catch {
    return null;
  }
}
