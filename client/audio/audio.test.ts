import { describe, expect, it } from "vitest";
import { songToMidi } from "../../shared/midi";
import { defaultSong } from "../../shared/song";
import { encodeMp3 } from "./mp3";
import { encodeWav } from "./render";
import { buildTimeline, programAt, sustainedEnd } from "./schedule";
import { findZones, parseSoundFont } from "./sf2";

/** The smallest useful SoundFont: one preset, one instrument, one looped sample on keys 0-127. */
function soundFont(): ArrayBuffer {
  const bytes = (...parts: number[][]) => parts.flat();
  const u16 = (v: number) => [v & 255, (v >> 8) & 255];
  const u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)];
  const text = (s: string, n: number) => Array.from({ length: n }, (_, i) => s.charCodeAt(i) || 0);
  const chunk = (id: string, data: number[]) => bytes(text(id, 4), u32(data.length), data, data.length & 1 ? [0] : []);
  const list = (type: string, ...chunks: number[][]) => chunk("LIST", bytes(text(type, 4), ...chunks));
  const gen = (op: number, value: number) => bytes(u16(op), u16(value));
  const phdr = (name: string, bag: number) => bytes(text(name, 20), u16(0), u16(0), u16(bag), u32(0), u32(0), u32(0));
  const sample = (name: string, end: number) => bytes(text(name, 20), u32(0), u32(end), u32(2), u32(end - 2), u32(22050), [69, 0], u16(0), u16(1));
  const body = bytes(
    text("sfbk", 4),
    list("sdta", chunk("smpl", Array.from({ length: 64 }, () => 1))),
    list("pdta",
      chunk("phdr", bytes(phdr("Test", 0), phdr("EOP", 1))),
      chunk("pbag", bytes(u16(0), u16(0), u16(1), u16(0))),
      chunk("pgen", bytes(gen(41, 0), gen(0, 0))),
      chunk("inst", bytes(text("I", 20), u16(0), text("EOI", 20), u16(1))),
      chunk("ibag", bytes(u16(0), u16(0), u16(3), u16(0))),
      chunk("igen", bytes(gen(43, 0x7f00), gen(54, 1), gen(53, 0), gen(0, 0))),
      chunk("shdr", bytes(sample("S", 32), sample("EOS", 0))),
    ),
  );
  return new Uint8Array(bytes(text("RIFF", 4), u32(body.length), body)).buffer;
}

describe("SoundFont", () => {
  it("reads presets and picks zones by key", () => {
    const font = parseSoundFont(soundFont());
    expect(findZones(font, 0, 0, 60, 100)[0]).toMatchObject({ rootKey: 69, loop: true, sampleRate: 22050, end: 32 });
    expect(findZones(font, 128, 0, 60, 100)).toEqual([]);
  });
  it("refuses other files", () => {
    expect(() => parseSoundFont(new Uint8Array(20).buffer)).toThrow("MUSIC_EDITOR_NOT_A_SOUNDFONT");
  });
});

describe("timeline", () => {
  const track = () => {
    const t = defaultSong().tracks[0];
    t.events = [{ id: "1", tick: 0, type: "controller", controller: 64, value: 127 }, { id: "2", tick: 960, type: "controller", controller: 64, value: 0 }, { id: "3", tick: 480, type: "program", value: 40 }];
    return t;
  };
  it("holds notes until the pedal comes up", () => {
    expect(sustainedEnd(track(), 480, 4000)).toBe(960);
    expect(sustainedEnd(track(), 1000, 4000)).toBe(1000);
  });
  it("uses the instrument in effect and clicks every beat", () => {
    expect(programAt(track(), 0)).toBe(0);
    expect(programAt(track(), 500)).toBe(40);
    expect(buildTimeline(defaultSong()).clicks.slice(0, 5).map((c) => [c.tick, c.accent])).toEqual([[0, true], [480, false], [960, false], [1440, false], [1920, true]]);
  });
});

describe("WAV", () => {
  it("writes a stereo 16-bit header and samples", () => {
    const wav = encodeWav([new Float32Array([1, -1]), new Float32Array([0, 0])], 44100);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe("RIFF");
    expect(wav.length).toBe(44 + 8);
    expect([wav[44], wav[45]]).toEqual([255, 127]);
  });
});

describe("bank select", () => {
  it("is heard from the tick it is set and exported ahead of the program", () => {
    const song = defaultSong();
    const track = song.tracks[0];
    track.events = [{ id: "b", tick: 0, type: "controller", controller: 0, value: 8 }];
    track.notes = [{ id: "n", tick: 0, duration: 480, pitch: 60, velocity: 100 }];
    expect(buildTimeline(song).notes[0].bank).toBe(8);
    const bytes = [...songToMidi(song)].join(",");
    expect(bytes.indexOf("176,0,8")).toBeLessThan(bytes.indexOf("192,0"));
  });
});

describe("MP3", () => {
  it("writes whole 192 kbps stereo frames for the length of the audio", async () => {
    const tone = Float32Array.from({ length: 44100 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / 44100) * 0.5);
    const mp3 = await encodeMp3([tone, tone], 44100);
    // MPEG-1 layer III frame header, 192 kbps, 44.1 kHz.
    expect([mp3[0], mp3[1], mp3[2] & 0xfc]).toEqual([0xff, 0xfb, 0xb0]);
    expect(mp3.length).toBeGreaterThan(23000);
    expect(mp3.length).toBeLessThan(27000);
  });
});
