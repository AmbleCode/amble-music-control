import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { MAX_HISTORY, MAX_NOTES_PER_TRACK, MAX_TICKS, MAX_TRACKS, defaultSong, songSchema, type Note, type Operation, type Song, type SongSnapshot, type Track } from "../shared/song";

interface Stored { revision: number; song: Song; past: Song[]; future: Song[] }
export interface Scope { projectId: string; workspaceId: string }

export class RevisionConflict extends Error {
  constructor(public readonly current: number) { super(`MUSIC_EDITOR_REVISION_CONFLICT: current revision is ${current}`); }
}

const nid = () => randomUUID().slice(0, 8);
const clone = <T,>(v: T): T => structuredClone(v);

function track(song: Song, id: string): Track {
  const t = song.tracks.find((x) => x.id === id);
  if (!t) throw new Error(`MUSIC_EDITOR_UNKNOWN_TRACK: ${id}`);
  return t;
}

/** Pure edit. Mutates a clone made by the caller. */
export function applyOperation(song: Song, op: Operation): void {
  switch (op.type) {
    case "set_title": song.title = op.title; return;
    case "set_tempo": {
      const tick = op.tick ?? 0;
      const i = song.tempos.findIndex((t) => t.tick === tick);
      if (i >= 0) song.tempos[i].bpm = op.bpm; else song.tempos.push({ tick, bpm: op.bpm });
      song.tempos.sort((a, b) => a.tick - b.tick);
      return;
    }
    case "set_time_signature": song.timeSignature = { numerator: op.numerator, denominator: op.denominator }; return;
    case "add_track": {
      if (song.tracks.length >= MAX_TRACKS) throw new Error("MUSIC_EDITOR_TOO_MANY_TRACKS");
      song.tracks.push({ id: nid(), name: op.name ?? `Track ${song.tracks.length + 1}`, program: op.program ?? 0, isDrums: op.isDrums ?? false, volume: 100, pan: 64, mute: false, solo: false, color: null, notes: [] });
      return;
    }
    case "remove_track": track(song, op.trackId); song.tracks = song.tracks.filter((t) => t.id !== op.trackId); return;
    case "set_track": {
      const t = track(song, op.trackId);
      const { type: _t, trackId: _i, ...patch } = op;
      for (const [k, v] of Object.entries(patch)) if (v !== undefined) (t as unknown as Record<string, unknown>)[k] = v;
      return;
    }
    case "add_notes": {
      const t = track(song, op.trackId);
      if (t.notes.length + op.notes.length > MAX_NOTES_PER_TRACK) throw new Error("MUSIC_EDITOR_TOO_MANY_NOTES");
      for (const n of op.notes) t.notes.push({ id: nid(), tick: n.tick, duration: n.duration, pitch: n.pitch, velocity: n.velocity ?? 100 });
      sortNotes(t); return;
    }
    case "update_notes": {
      const t = track(song, op.trackId);
      for (const p of op.notes) {
        const n = t.notes.find((x) => x.id === p.id);
        if (!n) throw new Error(`MUSIC_EDITOR_UNKNOWN_NOTE: ${p.id}`);
        if (p.tick !== undefined) n.tick = p.tick;
        if (p.duration !== undefined) n.duration = p.duration;
        if (p.pitch !== undefined) n.pitch = p.pitch;
        if (p.velocity !== undefined) n.velocity = p.velocity;
      }
      sortNotes(t); return;
    }
    case "remove_notes": { const t = track(song, op.trackId); const ids = new Set(op.noteIds); t.notes = t.notes.filter((n) => !ids.has(n.id)); return; }
    case "clear_track": track(song, op.trackId).notes = []; return;
    case "transpose": {
      const t = track(song, op.trackId); const ids = op.noteIds ? new Set(op.noteIds) : null;
      for (const n of t.notes) if (!ids || ids.has(n.id)) n.pitch = Math.min(127, Math.max(0, n.pitch + op.semitones));
      return;
    }
    case "quantize": {
      const t = track(song, op.trackId); const ids = op.noteIds ? new Set(op.noteIds) : null;
      for (const n of t.notes) if (!ids || ids.has(n.id)) n.tick = Math.min(MAX_TICKS, Math.round(n.tick / op.grid) * op.grid);
      sortNotes(t); return;
    }
    case "replace_track_notes": {
      const t = track(song, op.trackId);
      t.notes = op.notes.map((n): Note => ({ id: nid(), tick: n.tick, duration: n.duration, pitch: n.pitch, velocity: n.velocity ?? 100 }));
      sortNotes(t); return;
    }
  }
}
function sortNotes(t: Track) { t.notes.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch); }

export function createMusicEditorService({ dataDirectory }: { dataDirectory: string }) {
  const cache = new Map<string, Stored>();
  const file = (s: Scope) => path.join(dataDirectory, "songs", `${encodeURIComponent(s.projectId)}__${encodeURIComponent(s.workspaceId)}.json`);

  async function load(s: Scope): Promise<Stored> {
    const key = file(s);
    const hit = cache.get(key);
    if (hit) return hit;
    let stored: Stored;
    try {
      const raw = JSON.parse(await readFile(key, "utf8")) as Stored;
      songSchema.parse(raw.song);
      stored = { revision: raw.revision, song: raw.song, past: raw.past ?? [], future: raw.future ?? [] };
    } catch { stored = { revision: 1, song: defaultSong(), past: [], future: [] }; }
    cache.set(key, stored);
    return stored;
  }
  async function save(s: Scope, v: Stored) {
    const key = file(s);
    await mkdir(path.dirname(key), { recursive: true });
    const tmp = `${key}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(v));
    await rename(tmp, key);
  }
  const snap = (v: Stored): SongSnapshot => ({ revision: v.revision, song: clone(v.song), canUndo: v.past.length > 0, canRedo: v.future.length > 0 });
  const check = (v: Stored, rev: number) => { if (rev !== v.revision) throw new RevisionConflict(v.revision); };
  // One writer at a time per process keeps revisions consistent.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T,>(fn: () => Promise<T>): Promise<T> => { const r = chain.then(fn, fn); chain = r.catch(() => undefined); return r; };

  return {
    snapshot: (s: Scope) => serial(async () => snap(await load(s))),
    apply: (s: Scope, expected: number, op: Operation) => serial(async () => {
      const v = await load(s); check(v, expected);
      const next = clone(v.song); applyOperation(next, op); songSchema.parse(next);
      v.past.push(v.song); if (v.past.length > MAX_HISTORY) v.past.shift();
      v.song = next; v.future = []; v.revision += 1;
      await save(s, v); return snap(v);
    }),
    undo: (s: Scope, expected: number) => serial(async () => {
      const v = await load(s); check(v, expected);
      const prev = v.past.pop(); if (!prev) throw new Error("MUSIC_EDITOR_NOTHING_TO_UNDO");
      v.future.push(v.song); v.song = prev; v.revision += 1; await save(s, v); return snap(v);
    }),
    redo: (s: Scope, expected: number) => serial(async () => {
      const v = await load(s); check(v, expected);
      const next = v.future.pop(); if (!next) throw new Error("MUSIC_EDITOR_NOTHING_TO_REDO");
      v.past.push(v.song); v.song = next; v.revision += 1; await save(s, v); return snap(v);
    }),
    dispose() { cache.clear(); },
  };
}
export type MusicEditorService = ReturnType<typeof createMusicEditorService>;
