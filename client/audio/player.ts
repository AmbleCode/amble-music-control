import type { Song, Track } from "../../shared/song";
import { barsUntil, barAt } from "../../shared/timing";
import { audible, buildTimeline, firstAt, programAt, valueAt, type Timeline } from "./schedule";
import { createSynth, DEFAULT_SYNTH, type AudioCtx, type Channel, type Synth, type SynthSettings } from "./synth";
import type { SoundFont } from "./sf2";
import { buildTempoMap, secondsToTick, tickToSeconds, type TempoMap } from "./tempo-map";

export interface PlayerOptions {
  metronome: boolean;
  loop: boolean;
  /** Whether the built-in synth sounds; off when only external MIDI outputs are wanted. */
  internal: boolean;
}
/** Sends one MIDI message to external devices, `delayMs` from now. */
export type MidiSink = (bytes: number[], delayMs: number) => void;

export interface SongPlayer {
  play(song: Song, fromTick: number): void;
  /** Takes over an edited song without stopping. */
  update(song: Song): void;
  /** Stops and reports where the playhead was. */
  stop(): number | null;
  subscribe(listener: (tick: number | null) => void): () => void;
  setOptions(options: Partial<PlayerOptions>): void;
  setSynth(settings: SynthSettings): void;
  setSoundFont(font: SoundFont | null): void;
  setSink(sink: MidiSink | null): void;
  /** Sounds a key while it is held. Returns the release. */
  preview(track: Track, pitch: number, velocity?: number): () => void;
  dispose(): void;
}

const LOOKAHEAD_SECONDS = 0.2;
const SCHEDULER_INTERVAL_MS = 40;
const TICK_INTERVAL_MS = 33;

export function audioContextCtor(): (new (options?: { sampleRate?: number }) => AudioCtx) | null {
  const g = globalThis as { AudioContext?: unknown; webkitAudioContext?: unknown };
  return ((g.AudioContext ?? g.webkitAudioContext) as never) ?? null;
}

export function channelFor(song: Song, index: number): number {
  const track = song.tracks[index];
  if (track.isDrums) return 9;
  return track.channel ?? [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15][index % 15];
}

/** Puts one track's controls on its signal path, at `when` or right away. */
export function setControl(channel: Channel, type: "controller" | "pitchBend", controller: number | undefined, value: number, when: number): void {
  const set = (param: { setValueAtTime(v: number, t: number): unknown }, v: number) => param.setValueAtTime(v, when);
  if (type === "pitchBend") set(channel.bend.offset, ((value - 8192) / 8192) * 200);
  else if (controller === 1) set(channel.modulation.gain, (value / 127) * 60);
  else if (controller === 7) set(channel.volume.gain, Math.pow(value / 127, 1.5));
  else if (controller === 10) set(channel.pan.pan, Math.max(-1, Math.min(1, (value - 64) / 63)));
  else if (controller === 11) set(channel.expression.gain, Math.pow(value / 127, 1.5));
  else if (controller === 91) set(channel.reverb.gain, value / 127);
  else if (controller === 93) set(channel.chorus.gain, value / 127);
  else if (controller === 94) set(channel.delay.gain, value / 127);
}

/** Sets a channel to everything in effect at a tick, as when the playhead jumps there. */
export function chase(channel: Channel, track: Track, tick: number, when: number): void {
  for (const [controller, fallback] of [[1, 0], [7, track.volume], [10, track.pan], [11, 127], [91, 40], [93, 0], [94, 0]] as const) {
    setControl(channel, "controller", controller, valueAt(track, "controller", controller, tick, fallback), when);
  }
  setControl(channel, "pitchBend", undefined, valueAt(track, "pitchBend", undefined, tick, 8192), when);
}

interface Session {
  song: Song;
  timeline: Timeline;
  map: TempoMap;
  channels: Map<string, Channel>;
  /** Audio time `at` plays song second `seconds`; loop wraps append an entry. */
  anchors: { at: number; seconds: number }[];
  from: number;
  note: number; control: number; click: number;
  end: number;
  scheduler: ReturnType<typeof setInterval>;
  ticker: ReturnType<typeof setInterval>;
}

export function createSongPlayer(): SongPlayer {
  let synth: Synth | null = null;
  let session: Session | null = null;
  let disposed = false;
  let font: SoundFont | null = null;
  let settings = DEFAULT_SYNTH;
  let sink: MidiSink | null = null;
  let options: PlayerOptions = { metronome: false, loop: false, internal: true };
  const listeners = new Set<(tick: number | null) => void>();
  const previews = new Map<string, Channel>();
  const emit = (tick: number | null) => { for (const l of [...listeners]) l(tick); };

  const ensure = (): Synth | null => {
    if (disposed) return null;
    const Ctor = audioContextCtor();
    if (!Ctor) return null;
    if (!synth) synth = createSynth(new Ctor(), () => font, settings);
    if (synth.ctx.state === "suspended") void synth.ctx.resume().catch(() => undefined);
    return synth;
  };

  const anchor = (s: Session) => {
    const now = synth!.ctx.currentTime;
    let current = s.anchors[0];
    for (const a of s.anchors) if (a.at <= now) current = a;
    return current;
  };
  const currentTick = (s: Session) => {
    const a = anchor(s);
    return Math.round(secondsToTick(s.map, a.seconds + Math.max(0, synth!.ctx.currentTime - a.at)));
  };

  const send = (bytes: number[], when: number) => sink?.(bytes, Math.max(0, (when - synth!.ctx.currentTime) * 1000));

  const channelOf = (s: Session, index: number, when: number): Channel => {
    const track = s.song.tracks[index];
    let channel = s.channels.get(track.id);
    if (!channel) {
      channel = synth!.channel();
      channel.mute.gain.value = audible(s.song)[index] ? 1 : 0;
      chase(channel, track, s.from, when);
      s.channels.set(track.id, channel);
    }
    return channel;
  };

  /** Tells external devices each track's program, volume, pan and bend at the start point. */
  const sendSetup = (s: Session, tick: number, when: number) => {
    s.song.tracks.forEach((track, i) => {
      const ch = channelFor(s.song, i);
      for (const bank of [0, 32]) {
        const value = valueAt(track, "controller", bank, tick, -1);
        if (value >= 0) send([0xb0 | ch, bank, value], when);
      }
      send([0xc0 | ch, programAt(track, tick)], when);
      send([0xb0 | ch, 7, valueAt(track, "controller", 7, tick, track.volume)], when);
      send([0xb0 | ch, 10, valueAt(track, "controller", 10, tick, track.pan)], when);
      const bend = valueAt(track, "pitchBend", undefined, tick, 8192);
      send([0xe0 | ch, bend & 0x7f, bend >> 7], when);
    });
  };

  const seekIndexes = (s: Session, tick: number) => {
    s.note = firstAt(s.timeline.notes, tick);
    s.control = firstAt(s.timeline.controls, tick);
    s.click = firstAt(s.timeline.clicks, tick);
  };

  const pump = (s: Session): void => {
    const horizon = synth!.ctx.currentTime + LOOKAHEAD_SECONDS;
    for (let guard = 0; guard < 8; guard++) {
      const last = s.anchors[s.anchors.length - 1];
      const loop = options.loop && s.song.loop && s.song.loop.end > s.song.loop.start && secondsToTick(s.map, last.seconds) < s.song.loop.end ? s.song.loop : null;
      const limit = loop ? loop.end : Infinity;
      const whenOf = (tick: number) => last.at + (tickToSeconds(s.map, tick) - last.seconds);
      const due = (tick: number) => tick < limit && whenOf(tick) <= horizon;
      const on = audible(s.song);

      for (; s.control < s.timeline.controls.length && due(s.timeline.controls[s.control].tick); s.control++) {
        const { tick, trackIndex, event } = s.timeline.controls[s.control];
        const when = Math.max(whenOf(tick), synth!.ctx.currentTime);
        if (event.type !== "controller" && event.type !== "pitchBend") continue;
        setControl(channelOf(s, trackIndex, when), event.type, event.controller, event.value, when);
        const ch = channelFor(s.song, trackIndex);
        send(event.type === "pitchBend" ? [0xe0 | ch, event.value & 0x7f, event.value >> 7] : [0xb0 | ch, event.controller ?? 0, event.value], when);
      }
      for (; s.note < s.timeline.notes.length && due(s.timeline.notes[s.note].tick); s.note++) {
        const n = s.timeline.notes[s.note];
        if (!on[n.trackIndex]) continue;
        const track = s.song.tracks[n.trackIndex];
        const when = Math.max(whenOf(n.tick), synth!.ctx.currentTime);
        const off = Math.max(when + 0.02, whenOf(Math.min(n.end, limit)));
        if (options.internal) synth!.start(channelOf(s, n.trackIndex, when), { pitch: n.pitch, velocity: n.velocity, program: n.program, bank: n.bank, isDrums: track.isDrums }, when)(off);
        const ch = channelFor(s.song, n.trackIndex);
        send([0xc0 | ch, n.program], when);
        send([0x90 | ch, n.pitch, n.velocity], when);
        send([0x80 | ch, n.pitch, 0], off - 0.001);
      }
      for (; s.click < s.timeline.clicks.length && due(s.timeline.clicks[s.click].tick); s.click++) {
        const c = s.timeline.clicks[s.click];
        if (options.metronome) synth!.click(Math.max(whenOf(c.tick), synth!.ctx.currentTime), c.accent);
      }
      if (!loop || whenOf(loop.end) > horizon) return;
      // Wrap: everything from the loop start plays again, back to back.
      s.anchors.push({ at: whenOf(loop.end), seconds: tickToSeconds(s.map, loop.start) });
      for (const [id, channel] of s.channels) {
        const track = s.song.tracks.find((t) => t.id === id);
        if (track) chase(channel, track, loop.start, whenOf(loop.end));
      }
      seekIndexes(s, loop.start);
    }
  };

  const endSeconds = (s: Session) => {
    // Signal plays on for a few bars after the last note.
    const bars = barsUntil(s.song.timeSignatures, s.timeline.lastTick);
    const tail = barAt(s.song.timeSignatures, bars[bars.length - 1].end);
    return tickToSeconds(s.map, Math.max(tail.end, s.from + 1920));
  };

  const stop = (): number | null => {
    const s = session;
    if (!s) return null;
    const tick = currentTick(s);
    session = null;
    clearInterval(s.scheduler);
    clearInterval(s.ticker);
    synth?.silence();
    for (const channel of s.channels.values()) try { channel.pan.disconnect(); } catch { /* gone */ }
    for (let ch = 0; ch < 16; ch++) { sink?.([0xb0 | ch, 64, 0], 0); sink?.([0xb0 | ch, 123, 0], 0); }
    emit(null);
    return tick;
  };

  return {
    play(song, fromTick) {
      stop();
      const engine = ensure();
      if (!engine) return;
      const from = Math.max(0, Math.round(fromTick));
      const map = buildTempoMap(song.tempos);
      const s: Session = {
        song, timeline: buildTimeline(song), map, channels: new Map(), from, note: 0, control: 0, click: 0, end: 0,
        anchors: [{ at: engine.ctx.currentTime + 0.06, seconds: tickToSeconds(map, from) }],
        scheduler: setInterval(() => { if (session === s) pump(s); }, SCHEDULER_INTERVAL_MS),
        ticker: setInterval(() => {
          if (session !== s) return;
          const a = anchor(s);
          if (!options.loop && a.seconds + (engine.ctx.currentTime - a.at) >= s.end) { stop(); return; }
          emit(currentTick(s));
        }, TICK_INTERVAL_MS),
      };
      s.end = endSeconds(s);
      seekIndexes(s, from);
      session = s;
      sendSetup(s, from, s.anchors[0].at);
      pump(s);
      emit(from);
    },
    update(song) {
      const s = session;
      if (!s || s.song === song) return;
      const tick = currentTick(s);
      const tempoChanged = JSON.stringify(s.song.tempos) !== JSON.stringify(song.tempos);
      const resume = Math.max(tick, Math.round(secondsToTick(s.map, anchor(s).seconds + (synth!.ctx.currentTime + LOOKAHEAD_SECONDS - anchor(s).at))));
      s.song = song;
      s.timeline = buildTimeline(song);
      if (tempoChanged) {
        s.map = buildTempoMap(song.tempos);
        s.anchors = [{ at: synth!.ctx.currentTime, seconds: tickToSeconds(s.map, tick) }];
      }
      // What is already scheduled stays; carry on from the far side of the look-ahead.
      seekIndexes(s, resume);
      s.end = endSeconds(s);
      const on = audible(song);
      for (const [id, channel] of s.channels) {
        const i = song.tracks.findIndex((t) => t.id === id);
        channel.mute.gain.value = i >= 0 && on[i] ? 1 : 0;
        if (i >= 0) chase(channel, song.tracks[i], tick, synth!.ctx.currentTime);
      }
    },
    stop,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    setOptions(next) { options = { ...options, ...next }; },
    setSynth(next) { settings = next; synth?.apply(next); },
    setSoundFont(next) { font = next; },
    setSink(next) { sink = next; },
    preview(track, pitch, velocity = 100) {
      const engine = ensure();
      if (!engine) return () => undefined;
      let channel = previews.get(track.id);
      if (!channel) { channel = engine.channel(); previews.set(track.id, channel); }
      const when = engine.ctx.currentTime;
      chase(channel, track, 0, when);
      const release = options.internal ? engine.start(channel, { pitch, velocity, program: track.program, bank: valueAt(track, "controller", 0, 0, 0), isDrums: track.isDrums }, when) : null;
      const ch = track.isDrums ? 9 : (track.channel ?? 0);
      sink?.([0xc0 | ch, track.program], 0);
      sink?.([0x90 | ch, pitch, velocity], 0);
      return () => { release?.(engine.ctx.currentTime); sink?.([0x80 | ch, pitch, 0], 0); };
    },
    dispose() {
      if (disposed) return;
      stop();
      disposed = true;
      listeners.clear();
      synth?.dispose();
      void synth?.ctx.close().catch(() => undefined);
      synth = null;
    },
  };
}
