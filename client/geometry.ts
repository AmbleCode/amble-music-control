import { PPQ, type Note } from "../shared/song";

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

export const GRIDS = [
  { label: "1/1", ticks: PPQ * 4 },
  { label: "1/2", ticks: PPQ * 2 },
  { label: "1/4", ticks: PPQ },
  { label: "1/8", ticks: PPQ / 2 },
  { label: "1/16", ticks: PPQ / 4 },
  { label: "1/32", ticks: PPQ / 8 },
] as const;

export const tickToX = (tick: number, ppt: number) => tick * ppt;
export const xToTick = (x: number, ppt: number) => x / ppt;
/** Top edge of a pitch row; higher pitches are nearer the top. */
export const pitchToY = (pitch: number, keyHeight: number) => (METRICS.maxPitch - pitch) * keyHeight;
export const yToPitch = (y: number, keyHeight: number) =>
  Math.max(0, Math.min(METRICS.maxPitch, METRICS.maxPitch - Math.floor(y / keyHeight)));

export function snapTick(tick: number, grid: number, mode: "floor" | "round" = "floor"): number {
  if (grid <= 1) return Math.max(0, Math.round(tick));
  const steps = mode === "floor" ? Math.floor(tick / grid) : Math.round(tick / grid);
  return Math.max(0, steps * grid);
}

export function ticksPerBar(numerator: number, denominator: number): number {
  return Math.round((PPQ * 4 * numerator) / denominator);
}
export function ticksPerBeat(denominator: number): number {
  return Math.round((PPQ * 4) / denominator);
}

export interface GridLine { tick: number; kind: "bar" | "beat" | "grid" }

/** Grid lines between two ticks; a line is a bar, a beat or a finer grid step. */
export function gridLines(fromTick: number, toTick: number, grid: number, numerator: number, denominator: number): GridLine[] {
  const bar = ticksPerBar(numerator, denominator);
  const beat = ticksPerBeat(denominator);
  const step = Math.max(1, Math.min(grid, beat));
  const lines: GridLine[] = [];
  for (let tick = Math.floor(fromTick / step) * step; tick <= toTick; tick += step) {
    lines.push({ tick, kind: tick % bar === 0 ? "bar" : tick % beat === 0 ? "beat" : "grid" });
  }
  return lines;
}

export function contentTicks(notes: readonly Note[], numerator: number, denominator: number, minBars = 16): number {
  const bar = ticksPerBar(numerator, denominator);
  const end = notes.reduce((max, n) => Math.max(max, n.tick + n.duration), 0);
  return Math.max(minBars, Math.ceil(end / bar) + 4) * bar;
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
/** Note after dragging by a pixel delta; start edge keeps the end fixed. */
export function dragNote(note: Note, kind: DragKind, dxTicks: number, dPitch: number, grid: number): Note {
  if (kind === "move") {
    const tick = snapTick(note.tick + dxTicks, grid, "round");
    return { ...note, tick, pitch: Math.max(0, Math.min(127, note.pitch + dPitch)) };
  }
  if (kind === "resize-end") {
    const end = Math.max(note.tick + 1, snapTick(note.tick + note.duration + dxTicks, grid, "round"));
    return { ...note, duration: Math.max(1, end - note.tick) };
  }
  const end = note.tick + note.duration;
  const tick = Math.min(end - 1, snapTick(note.tick + dxTicks, grid, "round"));
  return { ...note, tick, duration: end - tick };
}
