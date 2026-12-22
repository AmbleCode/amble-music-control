import { describe, expect, it } from "vitest";
import { defaultSong } from "../shared/song";
import { previewOperation } from "./optimistic";

describe("previewOperation", () => {
  const song = { ...defaultSong() };
  song.tracks[0].notes = [{ id: "n1", tick: 0, duration: 480, pitch: 60, velocity: 90 }];
  it("updates and removes notes without touching the input", () => {
    const moved = previewOperation(song, { type: "update_notes", trackId: "t1", notes: [{ id: "n1", pitch: 62 }] });
    expect(moved.tracks[0].notes[0].pitch).toBe(62);
    expect(song.tracks[0].notes[0].pitch).toBe(60);
    expect(previewOperation(song, { type: "remove_notes", trackId: "t1", noteIds: ["n1"] }).tracks[0].notes).toHaveLength(0);
  });
  it("leaves unknowable edits to the server", () => {
    expect(previewOperation(song, { type: "add_track" })).toBe(song);
  });
  it("sets the first tempo", () => {
    expect(previewOperation(song, { type: "set_tempo", bpm: 90 }).tempos[0].bpm).toBe(90);
  });
});
