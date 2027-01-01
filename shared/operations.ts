import { midiToSong } from "./midi";
import {
  MAX_EVENTS_PER_TRACK, MAX_NOTES_PER_TRACK, MAX_TEMPOS, MAX_TICKS, MAX_TRACKS, defaultSong, emptyTrack,
  type Note, type Operation, type Song, type Track, type TrackEvent,
} from "./song";
import { barAt } from "./timing";

export function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function findTrack(song: Song, id: string): Track {
  const t = song.tracks.find((x) => x.id === id);
  if (!t) throw new Error(`MUSIC_EDITOR_UNKNOWN_TRACK: ${id}`);
  return t;
}

const sortNotes = (t: Track) => t.notes.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
const sortEvents = (t: Track) => t.events.sort((a, b) => a.tick - b.tick);
const sortByTick = <T extends { tick: number }>(list: T[]) => list.sort((a, b) => a.tick - b.tick);

/** The notes an edit applies to: listed ids, and/or notes starting inside [start, end). */
function scoped(t: Track, op: { noteIds?: string[]; start?: number; end?: number }): Note[] {
  const ids = op.noteIds ? new Set(op.noteIds) : null;
  return t.notes.filter((n) => (!ids || ids.has(n.id)) && n.tick >= (op.start ?? 0) && n.tick < (op.end ?? Infinity));
}

/** Two events of the same kind cannot share a tick: the newer one replaces the older. */
const sameSlot = (a: TrackEvent, b: TrackEvent) => a.tick === b.tick && a.type === b.type && a.controller === b.controller;
function insertEvents(t: Track, events: TrackEvent[]) {
  t.events = t.events.filter((old) => !events.some((e) => sameSlot(old, e)));
  t.events.push(...events);
  if (t.events.length > MAX_EVENTS_PER_TRACK) throw new Error("MUSIC_EDITOR_TOO_MANY_EVENTS");
  sortEvents(t);
}

export const curveAt = (curve: "linear" | "easeIn" | "easeOut" | undefined, x: number) =>
  curve === "easeIn" ? x * x : curve === "easeOut" ? 1 - (1 - x) * (1 - x) : x;

/** Evenly stepped points from one value to another, in either direction. */
export function rampPoints(from: number, to: number, step: number, startValue: number, endValue: number, curve?: "linear" | "easeIn" | "easeOut") {
  const lo = Math.min(from, to), hi = Math.max(from, to);
  const [a, b] = from <= to ? [startValue, endValue] : [endValue, startValue];
  const points: { tick: number; value: number }[] = [];
  for (let tick = lo; tick <= hi && points.length < 5000; tick += step) {
    const x = hi === lo ? 1 : (tick - lo) / (hi - lo);
    points.push({ tick, value: Math.round(a + (b - a) * curveAt(curve, x)) });
  }
  return points;
}

/** Deterministic noise so the panel preview and the saved result agree. */
function random(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

export function decodeBase64(data: string): Uint8Array {
  const binary = atob(data);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function insertTime(song: Song, at: number, length: number) {
  // Settings at the very start of the song stay there.
  const shiftSetting = (tick: number) => (tick >= at && tick > 0 ? Math.min(MAX_TICKS, tick + length) : tick);
  for (const t of song.tracks) {
    for (const n of t.notes) if (n.tick >= at) n.tick = Math.min(MAX_TICKS, n.tick + length);
    for (const e of t.events) e.tick = shiftSetting(e.tick);
  }
  for (const x of song.tempos) x.tick = shiftSetting(x.tick);
  for (const x of song.timeSignatures) x.tick = shiftSetting(x.tick);
  if (song.loop) song.loop = { start: song.loop.start >= at ? song.loop.start + length : song.loop.start, end: song.loop.end >= at ? song.loop.end + length : song.loop.end };
}

function deleteTime(song: Song, start: number, end: number) {
  const length = end - start;
  if (length <= 0) return;
  const shift = (tick: number) => (tick >= end ? tick - length : Math.min(tick, start));
  const keepSetting = (x: { tick: number }) => x.tick < start || x.tick >= end || x.tick === 0;
  const settle = <T extends { tick: number }>(list: T[], same: (a: T, b: T) => boolean) => {
    const moved = list.filter(keepSetting).map((x) => ({ ...x, tick: x.tick === 0 ? 0 : shift(x.tick) }));
    // Later settings win when two land on one tick.
    return sortByTick(moved.filter((x, i) => !moved.slice(i + 1).some((y) => y.tick === x.tick && same(x, y))));
  };
  for (const t of song.tracks) {
    t.notes = t.notes.filter((n) => n.tick < start || n.tick >= end);
    for (const n of t.notes) if (n.tick >= end) n.tick -= length;
    sortNotes(t);
    t.events = settle(t.events, (a, b) => a.type === b.type && a.controller === b.controller);
  }
  song.tempos = settle(song.tempos, () => true);
  song.timeSignatures = settle(song.timeSignatures, () => true);
  if (song.loop) song.loop = { start: shift(song.loop.start), end: shift(song.loop.end) };
}

function copyRange(song: Song, op: Extract<Operation, { type: "copy_range" }>) {
  const offset = op.toTick - op.start;
  const inRange = (x: { tick: number }) => x.tick >= op.start && x.tick < op.end;
  const taken = op.trackIds.map((trackId) => {
    const t = findTrack(song, trackId);
    return { index: song.tracks.indexOf(t), notes: t.notes.filter(inRange), events: t.events.filter(inRange) };
  });
  if (op.move) {
    for (const trackId of op.trackIds) {
      const t = findTrack(song, trackId);
      t.notes = t.notes.filter((n) => !inRange(n));
      t.events = t.events.filter((e) => !inRange(e));
    }
  }
  for (const part of taken) {
    const target = song.tracks[part.index + (op.trackOffset ?? 0)];
    if (!target) continue;
    const move = (tick: number) => clamp(tick + offset, 0, MAX_TICKS);
    target.notes.push(...part.notes.map((n) => ({ ...n, id: op.move ? n.id : newId(), tick: move(n.tick) })));
    if (target.notes.length > MAX_NOTES_PER_TRACK) throw new Error("MUSIC_EDITOR_TOO_MANY_NOTES");
    sortNotes(target);
    insertEvents(target, part.events.map((e) => ({ ...e, id: op.move ? e.id : newId(), tick: move(e.tick) })));
  }
}

/** Applies one edit to `song` in place; returns the song to keep (a different object for whole-song edits). */
export function applyOperation(song: Song, op: Operation): Song {
  switch (op.type) {
    case "batch": return op.operations.reduce<Song>(applyOperation, song);
    case "new_song": return defaultSong();
    case "import_midi": {
      const next = midiToSong(decodeBase64(op.data));
      if (!next.tracks.length) next.tracks.push(emptyTrack("t1", "Track 1"));
      return next;
    }
    case "set_title": song.title = op.title; break;
    case "set_tempo": {
      const tick = op.tick ?? 0;
      const found = song.tempos.find((t) => t.tick === tick);
      if (found) found.bpm = op.bpm; else song.tempos.push({ tick, bpm: op.bpm });
      sortByTick(song.tempos);
      break;
    }
    case "add_tempos": {
      for (const p of op.points) {
        song.tempos = song.tempos.filter((t) => t.tick !== p.tick);
        song.tempos.push({ ...p });
      }
      sortByTick(song.tempos);
      break;
    }
    case "remove_tempos": {
      const gone = new Set(op.ticks);
      const kept = song.tempos.filter((t) => !gone.has(t.tick));
      // A song always has a tempo; removing the last one falls back to 120.
      song.tempos = kept.length ? kept : [{ tick: 0, bpm: 120 }];
      break;
    }
    case "draw_tempo": {
      const points = rampPoints(op.from, op.to, op.step, op.startBpm, op.endBpm, op.curve);
      const lo = Math.min(op.from, op.to), hi = Math.max(op.from, op.to);
      song.tempos = sortByTick([...song.tempos.filter((t) => t.tick < lo || t.tick > hi), ...points.map((p) => ({ tick: p.tick, bpm: p.value }))]).slice(0, MAX_TEMPOS);
      break;
    }
    case "set_time_signature": {
      const tick = barAt(song.timeSignatures, op.tick ?? 0).start;
      const next = { tick, numerator: op.numerator, denominator: op.denominator };
      const i = song.timeSignatures.findIndex((s) => s.tick === tick);
      if (i >= 0) song.timeSignatures[i] = next; else song.timeSignatures.push(next);
      sortByTick(song.timeSignatures);
      break;
    }
    case "remove_time_signature": {
      const kept = song.timeSignatures.filter((s) => s.tick !== op.tick);
      if (kept.length) song.timeSignatures = kept;
      break;
    }
    case "move_time_signature": {
      const moving = song.timeSignatures.find((s) => s.tick === op.from);
      if (!moving || op.from === 0 || op.to === 0 || song.timeSignatures.some((s) => s.tick === op.to)) break;
      moving.tick = op.to;
      sortByTick(song.timeSignatures);
      break;
    }
    case "fill_incomplete_bar":
    case "delete_incomplete_bar": {
      const bar = barAt(song.timeSignatures, op.tick);
      const full = Math.round((1920 * bar.signature.numerator) / bar.signature.denominator);
      if (bar.end - bar.start >= full) break;
      if (op.type === "fill_incomplete_bar") insertTime(song, bar.end, full - (bar.end - bar.start));
      else deleteTime(song, bar.start, bar.end);
      break;
    }
    case "insert_time": insertTime(song, op.tick, op.length); break;
    case "delete_time": deleteTime(song, op.start, op.end); break;
    case "set_loop": song.loop = { start: Math.min(op.start, op.end), end: Math.max(op.start, op.end) }; break;
    case "clear_loop": song.loop = null; break;
    case "add_track": {
      if (song.tracks.length >= MAX_TRACKS) throw new Error("MUSIC_EDITOR_TOO_MANY_TRACKS");
      const { type: _type, id, ...patch } = op;
      const isDrums = patch.isDrums ?? patch.channel === 9;
      song.tracks.push(emptyTrack(id && !song.tracks.some((t) => t.id === id) ? id : newId(), patch.name ?? `Track ${song.tracks.length + 1}`, { ...patch, isDrums }));
      break;
    }
    case "remove_track": findTrack(song, op.trackId); song.tracks = song.tracks.filter((t) => t.id !== op.trackId); break;
    case "duplicate_track": {
      if (song.tracks.length >= MAX_TRACKS) throw new Error("MUSIC_EDITOR_TOO_MANY_TRACKS");
      const source = findTrack(song, op.trackId);
      const copy = structuredClone(source);
      copy.id = newId();
      for (const n of copy.notes) n.id = newId();
      for (const e of copy.events) e.id = newId();
      if (!copy.isDrums) delete copy.channel;
      song.tracks.splice(song.tracks.indexOf(source) + 1, 0, copy);
      break;
    }
    case "move_track": {
      const t = findTrack(song, op.trackId);
      song.tracks.splice(song.tracks.indexOf(t), 1);
      song.tracks.splice(Math.min(op.index, song.tracks.length), 0, t);
      break;
    }
    case "set_track": {
      const t = findTrack(song, op.trackId);
      const { type: _type, trackId: _id, ...patch } = op;
      for (const [k, v] of Object.entries(patch)) if (v !== undefined) (t as unknown as Record<string, unknown>)[k] = v;
      if (patch.channel !== undefined) t.isDrums = patch.channel === 9;
      else if (patch.isDrums === false && t.channel === 9) delete t.channel;
      else if (patch.isDrums === true) t.channel = 9;
      break;
    }
    case "add_notes":
    case "replace_track_notes": {
      const t = findTrack(song, op.trackId);
      if (op.type === "replace_track_notes") t.notes = [];
      if (t.notes.length + op.notes.length > MAX_NOTES_PER_TRACK) throw new Error("MUSIC_EDITOR_TOO_MANY_NOTES");
      const used = new Set(t.notes.map((n) => n.id));
      for (const n of op.notes) {
        const id = n.id && !used.has(n.id) ? n.id : newId();
        used.add(id);
        t.notes.push({ id, tick: n.tick, duration: n.duration, pitch: n.pitch, velocity: n.velocity ?? 100 });
      }
      sortNotes(t);
      break;
    }
    case "update_notes": {
      const t = findTrack(song, op.trackId);
      const byId = new Map(t.notes.map((n) => [n.id, n]));
      for (const p of op.notes) {
        const n = byId.get(p.id);
        if (!n) throw new Error(`MUSIC_EDITOR_UNKNOWN_NOTE: ${p.id}`);
        Object.assign(n, Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)));
      }
      sortNotes(t);
      break;
    }
    case "remove_notes": { const t = findTrack(song, op.trackId); const ids = new Set(op.noteIds); t.notes = t.notes.filter((n) => !ids.has(n.id)); break; }
    case "clear_track": findTrack(song, op.trackId).notes = []; break;
    case "transpose": {
      const t = findTrack(song, op.trackId);
      for (const n of scoped(t, op)) n.pitch = clamp(n.pitch + op.semitones, 0, 127);
      sortNotes(t);
      break;
    }
    case "quantize": {
      const t = findTrack(song, op.trackId);
      for (const n of scoped(t, op)) n.tick = Math.min(MAX_TICKS, Math.round(n.tick / op.grid) * op.grid);
      sortNotes(t);
      break;
    }
    case "humanize": {
      const t = findTrack(song, op.trackId);
      const next = random(op.seed ?? 1);
      const jitter = (amount: number) => Math.round((next() * 2 - 1) * amount);
      for (const n of scoped(t, op)) {
        n.tick = clamp(n.tick + jitter(op.timing), 0, MAX_TICKS);
        n.duration = clamp(n.duration + jitter(op.duration), 1, MAX_TICKS);
        n.velocity = clamp(n.velocity + jitter(op.velocity), 1, 127);
      }
      sortNotes(t);
      break;
    }
    case "set_velocity": {
      for (const n of scoped(findTrack(song, op.trackId), op)) {
        const v = op.mode === "replace" ? op.value : op.mode === "add" ? n.velocity + op.value : n.velocity * op.value;
        n.velocity = clamp(Math.round(v), 1, 127);
      }
      break;
    }
    case "add_events": {
      const t = findTrack(song, op.trackId);
      const used = new Set(t.events.map((e) => e.id));
      insertEvents(t, op.events.map((e) => ({ ...e, id: e.id && !used.has(e.id) ? e.id : newId() })));
      break;
    }
    case "update_events": {
      const t = findTrack(song, op.trackId);
      const changed = op.events.map((p) => {
        const e = t.events.find((x) => x.id === p.id);
        if (!e) throw new Error(`MUSIC_EDITOR_UNKNOWN_EVENT: ${p.id}`);
        return { ...e, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) } as TrackEvent;
      });
      const ids = new Set(changed.map((e) => e.id));
      t.events = t.events.filter((e) => !ids.has(e.id));
      insertEvents(t, changed);
      break;
    }
    case "remove_events": { const t = findTrack(song, op.trackId); const ids = new Set(op.eventIds); t.events = t.events.filter((e) => !ids.has(e.id)); break; }
    case "draw_events": {
      const t = findTrack(song, op.trackId);
      const controller = op.kind === "controller" ? (op.controller ?? 1) : undefined;
      const max = op.kind === "controller" ? 127 : 16383;
      const lo = Math.min(op.from, op.to), hi = Math.max(op.from, op.to);
      t.events = t.events.filter((e) => e.type !== op.kind || e.controller !== controller || e.tick < lo || e.tick > hi);
      insertEvents(t, rampPoints(op.from, op.to, op.step, op.startValue, op.endValue, op.curve).map((p) => ({ id: newId(), tick: p.tick, type: op.kind, ...(controller === undefined ? {} : { controller }), value: clamp(p.value, 0, max) })));
      break;
    }
    case "copy_range": copyRange(song, op); break;
    case "delete_range": {
      for (const trackId of op.trackIds) {
        const t = findTrack(song, trackId);
        t.notes = t.notes.filter((n) => n.tick < op.start || n.tick >= op.end);
        t.events = t.events.filter((e) => e.tick < op.start || e.tick >= op.end);
      }
      break;
    }
  }
  return song;
}

/** Mute and solo change what is heard, not the music, so they are not undo steps (as in Signal). */
export function isListeningOnly(op: Operation): boolean {
  if (op.type === "batch") return op.operations.every(isListeningOnly);
  return op.type === "set_track" && Object.entries(op).every(([k, v]) => v === undefined || ["type", "trackId", "mute", "solo"].includes(k));
}
