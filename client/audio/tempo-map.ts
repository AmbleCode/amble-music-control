import { PPQ } from "../../shared/song";

export interface TempoPoint {
  tick: number;
  bpm: number;
}

export interface TempoSegment {
  tick: number;
  seconds: number;
  secondsPerTick: number;
}

export type TempoMap = readonly TempoSegment[];

/** Builds a segment table from tempo changes (sorted, deduplicated; a tempo at tick 0 is guaranteed). */
export function buildTempoMap(tempos: readonly TempoPoint[]): TempoMap {
  const sorted = [...tempos].filter((t) => Number.isFinite(t.bpm) && t.bpm > 0).sort((a, b) => a.tick - b.tick);
  const points: TempoPoint[] = [];
  for (const t of sorted) {
    if (points.length > 0 && points[points.length - 1]!.tick === t.tick) points[points.length - 1] = t;
    else points.push(t);
  }
  if (points.length === 0) points.push({ tick: 0, bpm: 120 });
  if (points[0]!.tick > 0) points.unshift({ tick: 0, bpm: points[0]!.bpm });
  const segments: TempoSegment[] = [];
  let seconds = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    if (i > 0) {
      const prev = segments[i - 1]!;
      seconds = prev.seconds + (p.tick - prev.tick) * prev.secondsPerTick;
    }
    segments.push({ tick: p.tick, seconds, secondsPerTick: 60 / (p.bpm * PPQ) });
  }
  return segments;
}

export function tickToSeconds(map: TempoMap, tick: number): number {
  const t = Math.max(0, tick);
  let seg = map[0]!;
  for (let i = map.length - 1; i >= 0; i--) {
    if (map[i]!.tick <= t) { seg = map[i]!; break; }
  }
  return seg.seconds + (t - seg.tick) * seg.secondsPerTick;
}

export function secondsToTick(map: TempoMap, seconds: number): number {
  const s = Math.max(0, seconds);
  let seg = map[0]!;
  for (let i = map.length - 1; i >= 0; i--) {
    if (map[i]!.seconds <= s) { seg = map[i]!; break; }
  }
  return seg.tick + (s - seg.seconds) / seg.secondsPerTick;
}
