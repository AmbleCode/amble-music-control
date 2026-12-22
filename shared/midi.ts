import { MAX_NOTES_PER_TRACK, MAX_TICKS, MAX_TRACKS, PPQ, songSchema, type Note, type Song, type Track } from "./song";

/** Largest file midiToSong will look at. */
export const MAX_MIDI_BYTES = 8 * 1024 * 1024;
const MAX_TEMPOS = 512;
const MAX_CHUNKS = 1024;

export class MidiError extends Error {
  constructor(message: string) {
    super(`Invalid MIDI file: ${message}`);
    this.name = "MidiError";
  }
}

// ---------------------------------------------------------------- writer

function pushVlq(out: number[], value: number): void {
  let v = Math.max(0, Math.floor(value));
  const stack = [v & 0x7f];
  v = Math.floor(v / 128);
  while (v > 0) {
    stack.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  for (let i = stack.length - 1; i >= 0; i--) out.push(stack[i]!);
}

function pushString(out: number[], text: string): void {
  const bytes = new TextEncoder().encode(text);
  pushVlq(out, bytes.length);
  for (const b of bytes) out.push(b);
}

interface RawEvent {
  tick: number;
  order: number; // at equal ticks: meta (0) < note off (1) < program/controller (2) < note on (3)
  bytes: number[];
}

function trackChunk(events: RawEvent[]): number[] {
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  let last = 0;
  for (const ev of events) {
    pushVlq(body, ev.tick - last);
    last = ev.tick;
    for (const b of ev.bytes) body.push(b);
  }
  pushVlq(body, 0);
  body.push(0xff, 0x2f, 0x00);
  const n = body.length;
  return [0x4d, 0x54, 0x72, 0x6b, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff, ...body];
}

function metaText(type: number, text: string): number[] {
  const out = [0xff, type];
  pushString(out, text);
  return out;
}

export function songToMidi(song: Song): Uint8Array {
  const conductor: RawEvent[] = [];
  conductor.push({ tick: 0, order: 0, bytes: metaText(0x03, song.title) });
  const { numerator, denominator } = song.timeSignature;
  conductor.push({ tick: 0, order: 0, bytes: [0xff, 0x58, 0x04, numerator, Math.round(Math.log2(denominator)), 24, 8] });
  for (const t of song.tempos) {
    const us = Math.min(0xffffff, Math.max(1, Math.round(60_000_000 / t.bpm)));
    conductor.push({ tick: t.tick, order: 0, bytes: [0xff, 0x51, 0x03, (us >>> 16) & 0xff, (us >>> 8) & 0xff, us & 0xff] });
  }
  const chunks: number[][] = [trackChunk(conductor)];
  const melodicChannels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
  let melodicIndex = 0;
  for (const track of song.tracks) {
    const channel = track.isDrums ? 9 : melodicChannels[melodicIndex++ % melodicChannels.length]!;
    const ev: RawEvent[] = [];
    ev.push({ tick: 0, order: 0, bytes: metaText(0x03, track.name) });
    ev.push({ tick: 0, order: 2, bytes: [0xb0 | channel, 7, track.volume] });
    ev.push({ tick: 0, order: 2, bytes: [0xb0 | channel, 10, track.pan] });
    ev.push({ tick: 0, order: 2, bytes: [0xc0 | channel, track.program] });
    for (const n of track.notes) {
      ev.push({ tick: n.tick, order: 3, bytes: [0x90 | channel, n.pitch, n.velocity] });
      ev.push({ tick: n.tick + n.duration, order: 1, bytes: [0x80 | channel, n.pitch, 0] });
    }
    chunks.push(trackChunk(ev));
  }
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, (chunks.length >>> 8) & 0xff, chunks.length & 0xff, (PPQ >>> 8) & 0xff, PPQ & 0xff];
  const all = [...header];
  for (const c of chunks) for (const b of c) all.push(b);
  return Uint8Array.from(all);
}

// ---------------------------------------------------------------- reader

class Cursor {
  pos = 0;
  constructor(readonly bytes: Uint8Array, readonly end: number) {}
  get done(): boolean { return this.pos >= this.end; }
  u8(): number {
    if (this.pos >= this.end) throw new MidiError("unexpected end of data");
    return this.bytes[this.pos++]!;
  }
  take(n: number): Uint8Array {
    if (n < 0 || this.pos + n > this.end) throw new MidiError("event runs past the end of its track");
    const out = this.bytes.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  vlq(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.u8();
      value = value * 128 + (b & 0x7f);
      if ((b & 0x80) === 0) return value;
    }
    throw new MidiError("variable-length number is longer than four bytes");
  }
}

function u32(bytes: Uint8Array, at: number): number {
  return ((bytes[at]! * 0x1000000) + (bytes[at + 1]! << 16) + (bytes[at + 2]! << 8) + bytes[at + 3]!);
}

function cleanText(raw: Uint8Array, max: number): string {
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(raw); } catch { text = new TextDecoder("latin1").decode(raw); }
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

interface ChannelState {
  program: number | null;
  volume: number | null;
  pan: number | null;
  active: Map<number, { tick: number; velocity: number }[]>;
  notes: { tick: number; end: number; pitch: number; velocity: number }[];
}

const DENOMINATORS = [1, 2, 4, 8, 16, 32] as const;

export function midiToSong(bytes: Uint8Array): Song {
  if (!(bytes instanceof Uint8Array)) throw new MidiError("expected bytes");
  if (bytes.length > MAX_MIDI_BYTES) throw new MidiError(`file is larger than ${MAX_MIDI_BYTES} bytes`);
  if (bytes.length < 14) throw new MidiError("file is too short");
  if (u32(bytes, 0) !== 0x4d546864) throw new MidiError("missing MThd header");
  const headerLength = u32(bytes, 4);
  if (headerLength < 6 || 8 + headerLength > bytes.length) throw new MidiError("bad header length");
  const format = (bytes[8]! << 8) | bytes[9]!;
  const declaredTracks = (bytes[10]! << 8) | bytes[11]!;
  const division = (bytes[12]! << 8) | bytes[13]!;
  if (format > 2) throw new MidiError(`unsupported format ${format}`);
  if (division & 0x8000) throw new MidiError("SMPTE time division is not supported");
  if (division === 0) throw new MidiError("time division is zero");
  if (declaredTracks > MAX_CHUNKS) throw new MidiError("too many tracks");
  const scale = (t: number): number => Math.round((t * PPQ) / division);

  let title = "";
  let timeSignature = { numerator: 4, denominator: 4 as (typeof DENOMINATORS)[number] };
  let sawTimeSignature = false;
  const tempoByTick = new Map<number, number>();
  const tracks: Track[] = [];

  let pos = 8 + headerLength;
  let chunkIndex = 0;
  while (pos + 8 <= bytes.length) {
    const id = u32(bytes, pos);
    const length = u32(bytes, pos + 4);
    const start = pos + 8;
    if (start + length > bytes.length) throw new MidiError("chunk length runs past the end of the file");
    pos = start + length;
    if (id !== 0x4d54726b) continue; // unknown chunk: skip
    if (++chunkIndex > MAX_CHUNKS) throw new MidiError("too many tracks");
    const index = chunkIndex - 1;

    const cur = new Cursor(bytes, start + length);
    cur.pos = start;
    const channels = new Map<number, ChannelState>();
    let chunkName = "";
    let tick = 0;
    let status = 0;
    let sawEnd = false;
    const ensure = (ch: number): ChannelState => {
      let s = channels.get(ch);
      if (!s) {
        s = { program: null, volume: null, pan: null, active: new Map(), notes: [] };
        channels.set(ch, s);
      }
      return s;
    };
    const closeNote = (s: ChannelState, pitch: number, at: number): void => {
      const stack = s.active.get(pitch);
      const on = stack?.shift();
      if (!on) return;
      s.notes.push({ tick: on.tick, end: at, pitch, velocity: on.velocity });
    };

    while (!cur.done && !sawEnd) {
      tick += cur.vlq();
      let first = cur.u8();
      if (first < 0x80) {
        if (status === 0) throw new MidiError("data byte without a running status");
        cur.pos--;
        first = status;
      }
      if (first === 0xff) {
        status = 0;
        const type = cur.u8();
        const data = cur.take(cur.vlq());
        if (type === 0x2f) sawEnd = true;
        else if (type === 0x03) {
          if (!chunkName) chunkName = cleanText(data, 120);
        } else if (type === 0x51 && data.length === 3) {
          const us = (data[0]! << 16) | (data[1]! << 8) | data[2]!;
          if (us > 0) {
            const t = scale(tick);
            if (t <= MAX_TICKS && tempoByTick.size < MAX_TEMPOS * 4) {
              tempoByTick.set(t, Math.min(400, Math.max(20, Math.round((60_000_000 / us) * 1000) / 1000)));
            }
          }
        } else if (type === 0x58 && data.length >= 2 && !sawTimeSignature) {
          sawTimeSignature = true;
          const denom = 2 ** data[1]!;
          timeSignature = {
            numerator: Math.min(32, Math.max(1, data[0]!)),
            denominator: DENOMINATORS.find((d) => d === denom) ?? 4,
          };
        }
        continue;
      }
      if (first === 0xf0 || first === 0xf7) {
        status = 0;
        cur.take(cur.vlq());
        continue;
      }
      if (first >= 0xf1) throw new MidiError(`unsupported status byte 0x${first.toString(16)}`);
      status = first;
      const kind = first & 0xf0;
      const ch = first & 0x0f;
      const d1 = cur.u8();
      const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : cur.u8();
      if ((d1 & 0x80) !== 0 || (d2 & 0x80) !== 0) throw new MidiError("data byte has the high bit set");
      const s = ensure(ch);
      if (kind === 0x90 && d2 > 0) {
        const scaled = scale(tick);
        if (scaled > MAX_TICKS) continue;
        const stack = s.active.get(d1) ?? [];
        stack.push({ tick, velocity: d2 });
        s.active.set(d1, stack);
      } else if (kind === 0x80 || kind === 0x90) {
        closeNote(s, d1, tick);
      } else if (kind === 0xc0) {
        if (s.program === null) s.program = d1;
      } else if (kind === 0xb0) {
        if (d1 === 7 && s.volume === null) s.volume = d2;
        else if (d1 === 10 && s.pan === null) s.pan = d2;
      }
    }

    for (const s of channels.values()) {
      for (const [pitch, stack] of s.active) for (const on of [...stack]) { stack.shift(); s.notes.push({ tick: on.tick, end: Math.max(tick, on.tick + 1), pitch, velocity: on.velocity }); }
    }

    if (channels.size === 0) {
      if (format === 0 || index === 0) { if (!title) title = chunkName; }
      else if (chunkName && tracks.length < MAX_TRACKS) tracks.push(makeTrack(tracks.length, chunkName, 0, false, 100, 64, []));
      continue;
    }
    const hasNotes = [...channels.values()].some((c) => c.notes.length > 0);
    if (!title && chunkName && (format === 0 || index === 0 || !hasNotes)) title = chunkName;
    const sorted = [...channels.entries()].sort((a, b) => a[0] - b[0]);
    for (const [ch, s] of sorted) {
      if (format !== 0 && index === 0 && s.notes.length === 0) continue;
      if (tracks.length >= MAX_TRACKS) break;
      if (format === 0 && s.notes.length === 0 && s.program === null) continue;
      const notes = toNotes(s.notes, scale);
      const base = chunkName && format !== 0 ? chunkName : "";
      const name = sorted.length > 1 || !base ? (base ? `${base} ${ch + 1}` : ch === 9 ? "Drums" : `Track ${tracks.length + 1}`) : base;
      tracks.push(makeTrack(tracks.length, name.slice(0, 80), s.program ?? 0, ch === 9, s.volume ?? 100, s.pan ?? 64, notes));
    }
  }
  if (chunkIndex === 0) throw new MidiError("no track chunks");

  const tempos = [...tempoByTick.entries()].sort((a, b) => a[0] - b[0]).slice(0, MAX_TEMPOS).map(([t, bpm]) => ({ tick: t, bpm }));
  if (tempos.length === 0 || tempos[0]!.tick > 0) tempos.unshift({ tick: 0, bpm: tempos[0]?.bpm ?? 120 });
  if (tempos.length > MAX_TEMPOS) tempos.length = MAX_TEMPOS;

  const song = { title: title.slice(0, 120), tempos, timeSignature, tracks };
  const parsed = songSchema.safeParse(song);
  if (!parsed.success) throw new MidiError(`does not fit the song limits (${parsed.error.issues[0]?.message ?? "unknown"})`);
  return parsed.data;
}

function toNotes(raw: { tick: number; end: number; pitch: number; velocity: number }[], scale: (t: number) => number): Note[] {
  raw.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  const notes: Note[] = [];
  for (const r of raw) {
    if (notes.length >= MAX_NOTES_PER_TRACK) break;
    const tick = scale(r.tick);
    if (tick > MAX_TICKS) continue;
    const duration = Math.min(MAX_TICKS, Math.max(1, scale(r.end) - tick));
    notes.push({ id: `n${notes.length + 1}`, tick, duration, pitch: r.pitch, velocity: Math.min(127, Math.max(1, r.velocity)) });
  }
  return notes;
}

function makeTrack(index: number, name: string, program: number, isDrums: boolean, volume: number, pan: number, notes: Note[]): Track {
  return { id: `t${index + 1}`, name: name || `Track ${index + 1}`, program, isDrums, volume, pan, mute: false, solo: false, color: null, notes };
}
