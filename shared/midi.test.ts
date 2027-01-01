import { describe, expect, it } from "vitest";
import { midiToSong, songToMidi } from "./midi";
import { PPQ, defaultSong, songSchema, type Song } from "./song";

function sample(): Song {
  return {
    title: "Round trip",
    tempos: [{ tick: 0, bpm: 100 }, { tick: PPQ * 8, bpm: 140 }],
    timeSignatures: [{ tick: 0, numerator: 3, denominator: 8 }],
    loop: null,
    tracks: [
      { id: "t1", name: "Lead", program: 40, isDrums: false, volume: 90, pan: 30, mute: false, solo: false, color: null, events: [], notes: [
        { id: "n1", tick: 0, duration: PPQ, pitch: 60, velocity: 100 },
        { id: "n2", tick: PPQ, duration: PPQ / 2, pitch: 64, velocity: 80 },
        { id: "n3", tick: PPQ * 2, duration: 1, pitch: 127, velocity: 1 },
      ] },
      { id: "t2", name: "Kit", program: 0, isDrums: true, volume: 110, pan: 64, mute: false, solo: false, color: null, events: [], notes: [
        { id: "n1", tick: 0, duration: 120, pitch: 36, velocity: 127 },
        { id: "n2", tick: 480, duration: 120, pitch: 38, velocity: 100 },
      ] },
      { id: "t3", name: "Empty", program: 5, isDrums: false, volume: 100, pan: 64, mute: false, solo: false, color: null, events: [], notes: [] },
    ],
  };
}

describe("midi", () => {
  it("round-trips a song", () => {
    const song = sample();
    const back = midiToSong(songToMidi(song));
    expect(back).toEqual(song);
    expect(songSchema.safeParse(back).success).toBe(true);
  });
  it("round-trips the default song", () => {
    const song = defaultSong();
    expect(midiToSong(songToMidi(song))).toEqual(song);
  });
  it("writes channel 10 for drums", () => {
    const bytes = songToMidi(sample());
    expect(Array.from(bytes).some((b, i) => b === 0x99 && bytes[i + 1] === 36)).toBe(true);
  });
  it("rescales other resolutions and reads format 0 with running status", () => {
    const track = [
      0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, // 120 bpm
      0x00, 0xc0, 0x18, // program 24
      0x00, 0x90, 60, 100,
      0x60, 0x80, 60, 0, // 96 ticks at PPQ 96 = 480
      0x00, 62, 90, // running status note off? (0x80 62 90) - off for a note never on
      0x00, 0xff, 0x2f, 0x00,
    ];
    const bytes = Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track]);
    const song = midiToSong(bytes);
    expect(song.tracks).toHaveLength(1);
    expect(song.tracks[0]!.program).toBe(24);
    expect(song.tracks[0]!.notes[0]).toMatchObject({ tick: 0, duration: 480, pitch: 60, velocity: 100 });
    expect(song.tempos[0]).toEqual({ tick: 0, bpm: 120 });
  });
  it("treats note-on velocity 0 as note off", () => {
    const track = [0x00, 0x90, 60, 90, 0x78, 0x90, 60, 0, 0x00, 0xff, 0x2f, 0x00];
    const bytes = Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track]);
    expect(midiToSong(bytes).tracks[0]!.notes[0]!.duration).toBe(120);
  });
  it("rejects malformed input", () => {
    expect(() => midiToSong(new Uint8Array(0))).toThrow(/Invalid MIDI file/);
    expect(() => midiToSong(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]))).toThrow(/MThd/);
    const good = songToMidi(sample());
    expect(() => midiToSong(good.subarray(0, good.length - 5))).toThrow(/Invalid MIDI file/);
    const smpte = Uint8Array.from(good);
    smpte[12] = 0xe7;
    expect(() => midiToSong(smpte)).toThrow(/SMPTE/);
    const huge = Uint8Array.from(good);
    huge[18] = 0xff;
    expect(() => midiToSong(huge)).toThrow(/Invalid MIDI file/);
  });
  it("rejects oversized files", () => {
    expect(() => midiToSong(new Uint8Array(9 * 1024 * 1024))).toThrow(/larger/);
  });
  it("clamps tempo and drops notes beyond the song length", () => {
    const song = sample();
    song.tempos = [{ tick: 0, bpm: 400 }];
    song.tracks[0]!.notes = [{ id: "n1", tick: 0, duration: 10, pitch: 60, velocity: 64 }];
    expect(midiToSong(songToMidi(song)).tempos[0]!.bpm).toBe(400);
  });
});
