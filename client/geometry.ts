import { PPQ, type Note, type Song, type TimeSignature } from "../shared/song";
import { barAt, barLength, barsUntil, beatLength } from "../shared/timing";

/** Metrics follow Signal's published layout numbers (0.1 px per tick, 16 px keys, 64 px keyboard, 32 px ruler). */
export const METRICS = {
  pixelsPerTick: 0.1,
  keyHeight: 16,
  keyWidth: 64,
  rulerHeight: 32,
  velocityHeight: 96,
  maxPitch: 127,
  edgeGrab: 6,
  minNoteWidth: 3,
} as const;

export interface Grid { division: number; triplet: boolean; dotted: boolean; snap: boolean }
export const DEFAULT_GRID: Grid = { division: 8, triplet: false, dotted: false, snap: true };
/** Ticks in one grid step: a fraction of a whole note, optionally triplet or dotted. */
export function gridTicks(grid: Grid): number {
  const base = (PPQ * 4) / grid.division;
  return Math.max(1, Math.round(grid.triplet ? (base * 2) / 3 : grid.dotted ? base * 1.5 : base));
}

/** Snaps within the bar, so uneven steps (triplet, dotted) start again on every bar line. */
export function snapToGrid(tick: number, grid: Grid, signatures: readonly TimeSignature[], mode: "floor" | "round" = "round", free = false): number {
  if (!grid.snap || free) return Math.max(0, Math.round(tick));
  const bar = barAt(signatures, Math.max(0, tick));
  const step = gridTicks(grid);
  const offset = Math.max(0, tick) - bar.start;
  const snapped = bar.start + (mode === "floor" ? Math.floor(offset / step) : Math.round(offset / step)) * step;
  return Math.min(snapped, bar.end);
}

export const tickToX = (tick: number, ppt: number) => tick * ppt;
export const xToTick = (x: number, ppt: number) => x / ppt;
/** Top edge of a pitch row; higher pitches are nearer the top. */
export const pitchToY = (pitch: number, keyHeight: number) => (METRICS.maxPitch - pitch) * keyHeight;
export const yToPitch = (y: number, keyHeight: number) =>
  Math.max(0, Math.min(METRICS.maxPitch, METRICS.maxPitch - Math.floor(y / keyHeight)));

export interface GridLine { tick: number; kind: "bar" | "beat" | "grid" }

/** Grid lines between two ticks; a line is a bar, a beat or a finer grid step. Lines closer than `minStep` ticks are left out. */
export function gridLines(fromTick: number, toTick: number, step: number, signatures: readonly TimeSignature[], minStep = 0): GridLine[] {
  const lines: GridLine[] = [];
  for (const bar of barsUntil(signatures, toTick)) {
    if (bar.end < fromTick) continue;
    const beat = beatLength(bar.signature);
    lines.push({ tick: bar.start, kind: "bar" });
    const fine = step >= minStep && step < beat ? step : beat;
    if (fine < minStep) continue;
    for (let tick = bar.start + fine; tick < bar.end; tick += fine) {
      lines.push({ tick, kind: (tick - bar.start) % beat === 0 ? "beat" : "grid" });
    }
  }
  return lines;
}

/** Song length to lay out: at least 16 bars, with room after the last note. */
export function contentTicks(song: Pick<Song, "tracks" | "timeSignatures">, reach = 0): number {
  let end = reach;
  for (const t of song.tracks) for (const n of t.notes) end = Math.max(end, n.tick + n.duration);
  const bars = barsUntil(song.timeSignatures, end);
  const last = bars[bars.length - 1];
  const length = barLength(song.timeSignatures[song.timeSignatures.length - 1]);
  return last.end + length * Math.max(4, 16 - bars.length);
}

export type HitZone = "body" | "start" | "end";
export interface Hit { noteId: string; zone: HitZone }

export interface Rect { x: number; y: number; width: number; height: number }
export function noteRect(note: Pick<Note, "tick" | "duration" | "pitch">, ppt: number, keyHeight: number): Rect {
  return {
    x: tickToX(note.tick, ppt),
    y: pitchToY(note.pitch, keyHeight),
    width: Math.max(METRICS.minNoteWidth, note.duration * ppt),
    height: keyHeight,
  };
}

/** The topmost (last) note under a point and which part of it: left edge, right edge or body. */
export function hitTest(notes: readonly Note[], x: number, y: number, ppt: number, keyHeight: number): Hit | null {
  for (let i = notes.length - 1; i >= 0; i--) {
    const r = noteRect(notes[i], ppt, keyHeight);
    if (x < r.x || x > r.x + r.width || y < r.y || y >= r.y + r.height) continue;
    const grab = Math.min(METRICS.edgeGrab, r.width / 3);
    const zone: HitZone = x >= r.x + r.width - grab ? "end" : x <= r.x + grab ? "start" : "body";
    return { noteId: notes[i].id, zone };
  }
  return null;
}

export function notesInRect(notes: readonly Note[], area: Rect, ppt: number, keyHeight: number): string[] {
  const ids: string[] = [];
  for (const n of notes) {
    const r = noteRect(n, ppt, keyHeight);
    if (r.x < area.x + area.width && r.x + r.width > area.x && r.y < area.y + area.height && r.y + r.height > area.y) ids.push(n.id);
  }
  return ids;
}

export function normalizeRect(x0: number, y0: number, x1: number, y1: number): Rect {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
}

export const isBlackKey = (pitch: number) => [1, 3, 6, 8, 10].includes(((pitch % 12) + 12) % 12);
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const pitchName = (pitch: number) => `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;

/** Velocity from a y offset inside the lane (top is loud). */
export function yToVelocity(y: number, height: number): number {
  return Math.max(1, Math.min(127, Math.round(((height - y) / height) * 127)));
}
export const velocityToHeight = (velocity: number, height: number) => (velocity / 127) * height;

export type DragKind = "move" | "resize-start" | "resize-end";
/**
 * Notes after dragging one of them (the anchor) by a distance. The anchor snaps and the others
 * keep their distances; together they stop at the start of the song and at the edges of the keys.
 */
export function dragNotes(notes: readonly Note[], anchor: Note, kind: DragKind, dxTicks: number, dPitch: number, snap: (tick: number) => number, minLength: number): Note[] {
  if (kind === "move") {
    // A drag straight up or down changes only the pitch, even off the grid.
    let shift = dxTicks === 0 ? 0 : snap(anchor.tick + dxTicks) - anchor.tick;
    shift = Math.max(shift, -Math.min(...notes.map((n) => n.tick)));
    const pitch = Math.max(-Math.min(...notes.map((n) => n.pitch)), Math.min(METRICS.maxPitch - Math.max(...notes.map((n) => n.pitch)), dPitch));
    return notes.map((n) => ({ ...n, tick: n.tick + shift, pitch: n.pitch + pitch }));
  }
  if (kind === "resize-end") {
    const delta = snap(anchor.tick + anchor.duration + dxTicks) - anchor.tick - anchor.duration;
    return notes.map((n) => ({ ...n, duration: Math.max(minLength, n.duration + delta) }));
  }
  let delta = snap(anchor.tick + dxTicks) - anchor.tick;
  delta = Math.max(delta, -Math.min(...notes.map((n) => n.tick)));
  return notes.map((n) => {
    const move = Math.min(delta, n.duration - minLength);
    return { ...n, tick: n.tick + move, duration: n.duration - move };
  });
}
