import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { songToMidi } from "../shared/midi";
import { applyOperation, encodeBase64, isListeningOnly } from "../shared/operations";
import { MAX_HISTORY, defaultSong, migrateSong, songSchema, type Operation, type Song, type SongSnapshot } from "../shared/song";

export { applyOperation };

interface Stored { revision: number; song: Song; past: Song[]; future: Song[] }
export interface Scope { projectId: string; workspaceId: string }

export class RevisionConflict extends Error {
  constructor(public readonly current: number) { super(`MUSIC_EDITOR_REVISION_CONFLICT: current revision is ${current}`); }
}

const clone = <T,>(v: T): T => structuredClone(v);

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
      stored = { revision: raw.revision, song: migrateSong(raw.song), past: (raw.past ?? []).map(migrateSong), future: (raw.future ?? []).map(migrateSong) };
    } catch (error) {
      // Only a missing file starts a new song; a file that cannot be read is never overwritten.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("MUSIC_EDITOR_SONG_UNREADABLE");
      stored = { revision: 1, song: defaultSong(), past: [], future: [] };
    }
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
  /** Keeps the current mute and solo when stepping through history. */
  const keepListening = (from: Song, to: Song): Song => {
    const now = new Map(from.tracks.map((t) => [t.id, t]));
    return { ...to, tracks: to.tracks.map((t) => ({ ...t, mute: now.get(t.id)?.mute ?? t.mute, solo: now.get(t.id)?.solo ?? t.solo })) };
  };

  return {
    snapshot: (s: Scope) => serial(async () => snap(await load(s))),
    apply: (s: Scope, expected: number, op: Operation) => serial(async () => {
      const v = await load(s); check(v, expected);
      const next = songSchema.parse(applyOperation(clone(v.song), op));
      if (!isListeningOnly(op)) {
        v.past.push(v.song); if (v.past.length > MAX_HISTORY) v.past.shift();
        v.future = [];
      }
      v.song = next; v.revision += 1;
      await save(s, v); return snap(v);
    }),
    undo: (s: Scope, expected: number) => serial(async () => {
      const v = await load(s); check(v, expected);
      const prev = v.past.pop(); if (!prev) throw new Error("MUSIC_EDITOR_NOTHING_TO_UNDO");
      v.future.push(v.song); v.song = keepListening(v.song, prev); v.revision += 1; await save(s, v); return snap(v);
    }),
    redo: (s: Scope, expected: number) => serial(async () => {
      const v = await load(s); check(v, expected);
      const next = v.future.pop(); if (!next) throw new Error("MUSIC_EDITOR_NOTHING_TO_REDO");
      v.past.push(v.song); v.song = keepListening(v.song, next); v.revision += 1; await save(s, v); return snap(v);
    }),
    exportMidi: (s: Scope) => serial(async () => {
      const { song } = await load(s);
      const name = (song.title || "song").replace(/[\\/:*?"<>|]+/g, "-").trim() || "song";
      return { fileName: `${name}.mid`, data: encodeBase64(songToMidi(song)) };
    }),
    dispose() { cache.clear(); },
  };
}
export type MusicEditorService = ReturnType<typeof createMusicEditorService>;
