/** A small SoundFont 2 reader: enough of presets, instruments and generators to play a user's .sf2. */
export interface SfZone {
  keyLo: number; keyHi: number; velLo: number; velHi: number;
  start: number; end: number; loopStart: number; loopEnd: number; sampleRate: number;
  loop: boolean; rootKey: number; tune: number; scale: number; pan: number; gain: number;
  attack: number; hold: number; decay: number; sustain: number; release: number;
}
export interface SoundFont {
  name: string;
  samples: Int16Array;
  /** Keyed by bank * 128 + program; bank 128 holds drum kits. */
  presets: Map<number, { name: string; zones: SfZone[] }>;
}

type Gens = Map<number, number>;
const ADDITIVE_SKIP = new Set([41, 43, 44, 53]);

export function parseSoundFont(buffer: ArrayBuffer): SoundFont {
  const view = new DataView(buffer);
  const tag = (at: number) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
  const text = (at: number, n: number) => {
    let out = "";
    for (let i = 0; i < n; i++) { const c = view.getUint8(at + i); if (!c) break; out += String.fromCharCode(c); }
    return out;
  };
  if (buffer.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "sfbk") throw new Error("MUSIC_EDITOR_NOT_A_SOUNDFONT");
  const chunks = new Map<string, { at: number; size: number }>();
  let name = "SoundFont";
  const walk = (from: number, to: number) => {
    for (let at = from; at + 8 <= to;) {
      const id = tag(at), size = view.getUint32(at + 4, true);
      if (id === "LIST") walk(at + 12, Math.min(to, at + 8 + size));
      else chunks.set(id, { at: at + 8, size: Math.min(size, to - at - 8) });
      at += 8 + size + (size & 1);
    }
  };
  walk(12, buffer.byteLength);
  const need = (id: string) => {
    const chunk = chunks.get(id);
    if (!chunk) throw new Error("MUSIC_EDITOR_NOT_A_SOUNDFONT");
    return chunk;
  };
  const inam = chunks.get("INAM");
  if (inam) name = text(inam.at, inam.size) || name;
  const smpl = need("smpl");
  const samples = new Int16Array(buffer.slice(smpl.at, smpl.at + (smpl.size & ~1)));

  const records = <T,>(id: string, size: number, read: (at: number) => T): T[] => {
    const chunk = need(id);
    return Array.from({ length: Math.floor(chunk.size / size) }, (_, i) => read(chunk.at + i * size));
  };
  const phdr = records("phdr", 38, (at) => ({ name: text(at, 20), program: view.getUint16(at + 20, true), bank: view.getUint16(at + 22, true), bag: view.getUint16(at + 24, true) }));
  const inst = records("inst", 22, (at) => ({ bag: view.getUint16(at + 20, true) }));
  const bag = (at: number) => view.getUint16(at, true);
  const gen = (at: number) => ({ op: view.getUint16(at, true), raw: view.getUint16(at + 2, true), amount: view.getInt16(at + 2, true) });
  const pbag = records("pbag", 4, bag), ibag = records("ibag", 4, bag);
  const pgen = records("pgen", 4, gen), igen = records("igen", 4, gen);
  const shdr = records("shdr", 46, (at) => ({
    start: view.getUint32(at + 20, true), end: view.getUint32(at + 24, true), loopStart: view.getUint32(at + 28, true), loopEnd: view.getUint32(at + 32, true),
    rate: view.getUint32(at + 36, true), root: view.getUint8(at + 40), correction: view.getInt8(at + 41), type: view.getUint16(at + 44, true),
  }));

  /** Zones of one preset or instrument, with the leading global zone folded into the others. */
  const zonesOf = (bags: number[], gens: ReturnType<typeof gen>[], from: number, to: number, terminal: number): Gens[] => {
    let global: Gens = new Map();
    const out: Gens[] = [];
    for (let i = from; i < to && i + 1 < bags.length; i++) {
      const map: Gens = new Map();
      for (let g = bags[i]; g < bags[i + 1] && g < gens.length; g++) {
        const { op, raw, amount } = gens[g];
        map.set(op, op === 43 || op === 44 || op === 41 || op === 53 ? raw : amount);
      }
      if (map.has(terminal)) out.push(new Map([...global, ...map]));
      else if (i === from) global = map;
    }
    return out;
  };

  const presets: SoundFont["presets"] = new Map();
  for (let p = 0; p + 1 < phdr.length; p++) {
    const header = phdr[p];
    const zones: SfZone[] = [];
    for (const pz of zonesOf(pbag, pgen, header.bag, phdr[p + 1].bag, 41)) {
      const i = pz.get(41)!;
      if (i + 1 >= inst.length) continue;
      for (const iz of zonesOf(ibag, igen, inst[i].bag, inst[i + 1].bag, 53)) {
        const sample = shdr[iz.get(53)!];
        if (!sample || sample.type & 0x8000) continue;
        const range = (op: number): [number, number] => {
          const a = iz.get(op) ?? 0x7f00, b = pz.get(op) ?? 0x7f00;
          return [Math.max(a & 0xff, b & 0xff), Math.min(a >> 8, b >> 8)];
        };
        const [keyLo, keyHi] = range(43), [velLo, velHi] = range(44);
        if (keyLo > keyHi || velLo > velHi) continue;
        const value = (op: number, fallback: number) => (iz.get(op) ?? fallback) + (ADDITIVE_SKIP.has(op) ? 0 : (pz.get(op) ?? 0));
        const seconds = (op: number, max: number) => Math.min(max, Math.pow(2, value(op, -12000) / 1200));
        const offset = (fine: number, coarse: number) => (iz.get(fine) ?? 0) + (iz.get(coarse) ?? 0) * 32768;
        const root = iz.get(58);
        zones.push({
          keyLo, keyHi, velLo, velHi, sampleRate: sample.rate,
          start: sample.start + offset(0, 4), end: sample.end + offset(1, 12),
          loopStart: sample.loopStart + offset(2, 45), loopEnd: sample.loopEnd + offset(3, 50),
          loop: ((iz.get(54) ?? 0) & 1) === 1,
          rootKey: root !== undefined && root >= 0 ? root : sample.root <= 127 ? sample.root : 60,
          tune: value(51, 0) * 100 + value(52, 0) + sample.correction,
          scale: value(56, 100),
          pan: Math.max(-1, Math.min(1, value(17, 0) / 500)),
          // Most fonts are authored for the 0.4 attenuation scale of the original hardware.
          gain: Math.pow(10, -(Math.max(0, value(48, 0)) * 0.4) / 200),
          attack: seconds(34, 20), hold: seconds(35, 20), decay: seconds(36, 60),
          sustain: Math.pow(10, -Math.max(0, Math.min(1440, value(37, 0))) / 200),
          release: seconds(38, 20),
        });
      }
    }
    if (zones.length) presets.set(header.bank * 128 + header.program, { name: header.name, zones });
  }
  if (!presets.size) throw new Error("MUSIC_EDITOR_SOUNDFONT_HAS_NO_PRESETS");
  return { name, samples, presets };
}

export function findZones(font: SoundFont, bank: number, program: number, key: number, velocity: number): SfZone[] {
  const preset = font.presets.get(bank * 128 + program) ?? font.presets.get((bank === 128 ? 128 : 0) * 128 + (bank === 128 ? 0 : program));
  return preset ? preset.zones.filter((z) => key >= z.keyLo && key <= z.keyHi && velocity >= z.velLo && velocity <= z.velHi) : [];
}
