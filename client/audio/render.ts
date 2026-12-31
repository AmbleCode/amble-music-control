/** Renders the whole song offline and packs it as a 16-bit stereo WAV or an MP3 file. */
import type { Song } from "../../shared/song";
import { encodeMp3 } from "./mp3";
import { channelFor, chase, setControl } from "./player";
import { audible, buildTimeline } from "./schedule";
import type { SoundFont } from "./sf2";
import { createSynth, type SynthSettings } from "./synth";
import { buildTempoMap, tickToSeconds } from "./tempo-map";

export const MAX_EXPORT_SECONDS = 600;

export function encodeWav(channels: readonly Float32Array[], sampleRate: number): Uint8Array {
  const frames = channels[0]?.length ?? 0;
  const size = frames * channels.length * 2;
  const view = new DataView(new ArrayBuffer(44 + size));
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)); };
  text(0, "RIFF"); view.setUint32(4, 36 + size, true); text(8, "WAVE"); text(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * channels.length * 2, true);
  view.setUint16(32, channels.length * 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, size, true);
  let at = 44;
  for (let i = 0; i < frames; i++) for (const data of channels) {
    view.setInt16(at, Math.round(Math.max(-1, Math.min(1, data[i])) * 32767), true);
    at += 2;
  }
  return new Uint8Array(view.buffer);
}

async function render(song: Song, font: SoundFont | null, settings: SynthSettings): Promise<{ channels: [Float32Array, Float32Array]; rate: number }> {
  const Offline = (globalThis as { OfflineAudioContext?: new (c: number, l: number, r: number) => any }).OfflineAudioContext; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!Offline) throw new Error("MUSIC_EDITOR_AUDIO_UNAVAILABLE");
  const timeline = buildTimeline(song);
  if (!timeline.notes.length) throw new Error("MUSIC_EDITOR_SONG_TOO_SHORT");
  const map = buildTempoMap(song.tempos);
  const seconds = tickToSeconds(map, timeline.lastTick) + 2;
  if (seconds > MAX_EXPORT_SECONDS) throw new Error("MUSIC_EDITOR_SONG_TOO_LONG");
  const rate = 44100;
  const ctx = new Offline(2, Math.ceil(seconds * rate), rate);
  // Voices are all scheduled up front, so the live voice limit does not apply.
  const synth = createSynth(ctx, () => font, { ...settings, maxVoices: Infinity });
  const channels = song.tracks.map((track) => { const c = synth.channel(); chase(c, track, 0, 0); return c; });
  const on = audible(song);
  for (const { tick, trackIndex, event } of timeline.controls) {
    if (event.type === "controller" || event.type === "pitchBend") setControl(channels[trackIndex], event.type, event.controller, event.value, tickToSeconds(map, tick));
  }
  for (const n of timeline.notes) {
    if (!on[n.trackIndex]) continue;
    const when = tickToSeconds(map, n.tick);
    synth.start(channels[n.trackIndex], { pitch: n.pitch, velocity: n.velocity, program: n.program, bank: n.bank, isDrums: channelFor(song, n.trackIndex) === 9 }, when)(tickToSeconds(map, n.end));
  }
  const rendered = await ctx.startRendering();
  return { channels: [rendered.getChannelData(0), rendered.getChannelData(1)], rate };
}

export type AudioFormat = "wav" | "mp3";

export async function renderAudio(format: AudioFormat, song: Song, font: SoundFont | null, settings: SynthSettings): Promise<Uint8Array> {
  const { channels, rate } = await render(song, font, settings);
  return format === "mp3" ? encodeMp3(channels, rate) : encodeWav(channels, rate);
}
