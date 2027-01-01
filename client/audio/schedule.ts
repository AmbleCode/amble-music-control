/** Turns a song into timed sound events. Pure, so it can be tested without an audio device. */
import type { Song, Track, TrackEvent } from "../../shared/song";
import { barsUntil, beatLength } from "../../shared/timing";

export interface NoteEvent { tick: number; end: number; pitch: number; velocity: number; program: number; bank: number; trackIndex: number }
export interface ControlEvent { tick: number; trackIndex: number; event: TrackEvent }
export interface Timeline { notes: NoteEvent[]; controls: ControlEvent[]; clicks: { tick: number; accent: boolean }[]; lastTick: number }

export const HOLD_PEDAL = 64;

export function programAt(track: Track, tick: number): number {
  let program = track.program;
  for (const e of track.events) if (e.type === "program" && e.tick <= tick) program = e.value;
  return program;
}

/** The value of a controller (or pitch bend) in effect at a tick. */
export function valueAt(track: Track, type: "controller" | "pitchBend", controller: number | undefined, tick: number, fallback: number): number {
  let value = fallback;
  for (const e of track.events) if (e.type === type && e.controller === controller && e.tick <= tick) value = e.value;
  return value;
}

/** A note released while the hold pedal is down rings until the pedal comes up. */
export function sustainedEnd(track: Track, end: number, songEnd: number): number {
  const pedal = track.events.filter((e) => e.type === "controller" && e.controller === HOLD_PEDAL);
  let down = false;
  for (const e of pedal) {
    if (e.tick > end) {
      if (!down) return end;
      if (e.value < 64) return e.tick;
    }
    down = e.value >= 64;
  }
  return down ? Math.max(end, songEnd) : end;
}

export function buildTimeline(song: Song): Timeline {
  const lastTick = song.tracks.reduce((m, t) => t.notes.reduce((n, x) => Math.max(n, x.tick + x.duration), t.events.reduce((n, e) => Math.max(n, e.tick), m)), 0);
  const notes: NoteEvent[] = [];
  const controls: ControlEvent[] = [];
  song.tracks.forEach((track, trackIndex) => {
    for (const n of track.notes) notes.push({ tick: n.tick, end: sustainedEnd(track, n.tick + n.duration, lastTick), pitch: n.pitch, velocity: n.velocity, program: programAt(track, n.tick), bank: valueAt(track, "controller", 0, n.tick, 0), trackIndex });
    for (const event of track.events) if (event.type === "controller" || event.type === "pitchBend") controls.push({ tick: event.tick, trackIndex, event });
  });
  notes.sort((a, b) => a.tick - b.tick);
  controls.sort((a, b) => a.tick - b.tick);
  const clicks: Timeline["clicks"] = [];
  // Clicks run past the last note so the metronome keeps going while writing.
  for (const bar of barsUntil(song.timeSignatures, lastTick + 1920 * 64)) {
    const beat = beatLength(bar.signature);
    for (let tick = bar.start; tick < bar.end; tick += beat) clicks.push({ tick, accent: tick === bar.start });
  }
  return { notes, controls, clicks, lastTick };
}

/** First index at or after a tick in a list sorted by tick. */
export function firstAt(list: readonly { tick: number }[], tick: number): number {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].tick < tick) lo = mid + 1; else hi = mid;
  }
  return lo;
}

export function audible(song: Song): boolean[] {
  const anySolo = song.tracks.some((t) => t.solo);
  return song.tracks.map((t) => (anySolo ? t.solo : !t.mute));
}
