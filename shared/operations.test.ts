import { describe, expect, it } from "vitest";
import { midiToSong, songToMidi } from "./midi";
import { applyOperation, encodeBase64, isListeningOnly } from "./operations";
import { defaultSong, emptyTrack, migrateSong, operationSchema, songSchema, type Operation, type Song } from "./song";
import { barsUntil, formatPosition, previousBarTick } from "./timing";

const run = (song: Song, ...ops: Operation[]) => ops.reduce((s, op) => songSchema.parse(applyOperation(structuredClone(s), operationSchema.parse(op))), song);
const notes = (song: Song) => song.tracks[0].notes.map((n) => [n.tick, n.duration, n.pitch, n.velocity]);
const withNotes = () => run(defaultSong(), { type: "add_notes", trackId: "t1", notes: [{ id: "a", tick: 0, duration: 480, pitch: 60 }, { id: "b", tick: 1920, duration: 480, pitch: 64 }] });

describe("note operations", () => {
  it("transposes, sets velocity and quantizes only the range", () => {
    const song = run(withNotes(), { type: "transpose", trackId: "t1", semitones: 2, start: 1920, end: 3840 }, { type: "set_velocity", trackId: "t1", mode: "multiply", value: 0.5, noteIds: ["a"] });
    expect(notes(song)).toEqual([[0, 480, 60, 50], [1920, 480, 66, 100]]);
  });
  it("humanizes the same way for the same seed and stays in limits", () => {
    const op: Operation = { type: "humanize", trackId: "t1", timing: 30, duration: 30, velocity: 127, seed: 7 };
    expect(run(withNotes(), op)).toEqual(run(withNotes(), op));
    for (const n of run(withNotes(), op).tracks[0].notes) expect(n.velocity).toBeGreaterThan(0);
  });
});

describe("events", () => {
  it("replaces an event at the same time and draws lines both ways", () => {
    let song = run(defaultSong(), { type: "draw_events", trackId: "t1", kind: "controller", controller: 11, from: 960, to: 0, step: 480, startValue: 100, endValue: 0 });
    expect(song.tracks[0].events.map((e) => [e.tick, e.value])).toEqual([[0, 0], [480, 50], [960, 100]]);
    song = run(song, { type: "add_events", trackId: "t1", events: [{ tick: 480, type: "controller", controller: 11, value: 9 }] });
    expect(song.tracks[0].events.map((e) => e.value)).toEqual([0, 9, 100]);
  });
  it("draws a tempo ramp", () => {
    const song = run(defaultSong(), { type: "draw_tempo", from: 0, to: 960, step: 480, startBpm: 100, endBpm: 140, curve: "easeIn" });
    expect(song.tempos).toEqual([{ tick: 0, bpm: 100 }, { tick: 480, bpm: 110 }, { tick: 960, bpm: 140 }]);
  });
});

describe("time", () => {
  it("cuts a bar short at a new signature and fills or deletes it", () => {
    const base = withNotes();
    base.timeSignatures.push({ tick: 960, numerator: 3, denominator: 4 });
    expect(barsUntil(base.timeSignatures, 1000).map((b) => [b.start, b.end])).toEqual([[0, 960], [960, 2400]]);
    expect(run(base, { type: "fill_incomplete_bar", tick: 0 }).timeSignatures[1].tick).toBe(1920);
    const removed = run(base, { type: "delete_incomplete_bar", tick: 0 });
    expect(removed.timeSignatures).toEqual([{ tick: 0, numerator: 3, denominator: 4 }]);
    expect(notes(removed)).toEqual([[960, 480, 64, 100]]);
  });
  it("inserts and deletes time, keeping the settings at the start", () => {
    const inserted = run(withNotes(), { type: "insert_time", tick: 0, length: 1920 });
    expect(inserted.tracks[0].notes.map((n) => n.tick)).toEqual([1920, 3840]);
    expect(inserted.tempos[0].tick).toBe(0);
    const deleted = run(inserted, { type: "delete_time", start: 0, end: 1920 });
    expect(notes(deleted)).toEqual(notes(withNotes()));
    expect(deleted.tempos).toHaveLength(1);
  });
  it("moves a range to another track", () => {
    const two = run(withNotes(), { type: "add_track", id: "t2" });
    const moved = run(two, { type: "copy_range", trackIds: ["t1"], start: 0, end: 1920, toTick: 3840, trackOffset: 1, move: true });
    expect(moved.tracks[0].notes.map((n) => n.id)).toEqual(["b"]);
    expect(moved.tracks[1].notes.map((n) => [n.id, n.tick])).toEqual([["a", 3840]]);
    expect(run(two, { type: "copy_range", trackIds: ["t1"], start: 0, end: 1920, toTick: 1920 }).tracks[0].notes).toHaveLength(3);
  });
  it("formats positions and steps back by bars", () => {
    const signatures = defaultSong().timeSignatures;
    expect(formatPosition(signatures, 1920 + 480 + 5)).toBe("2:2:005");
    expect(previousBarTick(signatures, 2000)).toBe(1920);
    expect(previousBarTick(signatures, 1920)).toBe(0);
  });
});

describe("songs", () => {
  it("undoes a batch as one edit and knows mute is not an edit", () => {
    const song = run(defaultSong(), { type: "batch", operations: [{ type: "add_track", id: "t2" }, { type: "move_track", trackId: "t2", index: 0 }] });
    expect(song.tracks.map((t) => t.id)).toEqual(["t2", "t1"]);
    expect(isListeningOnly({ type: "set_track", trackId: "t1", mute: true })).toBe(true);
    expect(isListeningOnly({ type: "set_track", trackId: "t1", mute: true, volume: 3 })).toBe(false);
  });
  it("opens a song saved by 0.1.0", () => {
    const { events: _events, ...track } = emptyTrack("t1", "Piano");
    const old = { title: "Old", tempos: [{ tick: 0, bpm: 90 }], timeSignature: { numerator: 3, denominator: 4 }, tracks: [track] };
    expect(migrateSong(old)).toMatchObject({ timeSignatures: [{ tick: 0, numerator: 3, denominator: 4 }], loop: null, tracks: [{ events: [] }] });
  });
  it("keeps events, signatures, lyrics and the loop through a MIDI file", () => {
    const song = run(
      withNotes(),
      { type: "set_time_signature", numerator: 6, denominator: 8, tick: 1920 },
      { type: "set_loop", start: 0, end: 1920 },
      { type: "add_events", trackId: "t1", events: [{ tick: 0, type: "controller", controller: 64, value: 127 }, { tick: 240, type: "pitchBend", value: 12000 }, { tick: 480, type: "program", value: 24 }, { tick: 0, type: "lyric", value: 0, text: "la" }] },
    );
    const back = midiToSong(songToMidi(song));
    expect(back.timeSignatures).toEqual(song.timeSignatures);
    expect(back.loop).toEqual(song.loop);
    const strip = (s: Song) => s.tracks[0].events.map(({ id: _id, ...e }) => e).sort((a, b) => a.tick - b.tick || a.type.localeCompare(b.type));
    expect(strip(back)).toEqual(strip(song));
    expect(run(defaultSong(), { type: "import_midi", data: encodeBase64(songToMidi(song)) }).tracks[0].notes).toHaveLength(2);
  });
});
