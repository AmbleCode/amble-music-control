import { PPQ, type Song, type Track } from "../../shared/song";
import { buildTempoMap, secondsToTick, tickToSeconds, type TempoMap } from "./tempo-map";

// Minimal Web Audio typings: the project builds without the DOM lib.
interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
  setTargetAtTime(value: number, time: number, timeConstant: number): unknown;
  cancelScheduledValues(time: number): unknown;
}
interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown;
  disconnect(): void;
}
interface GainNodeLike extends AudioNodeLike { gain: AudioParamLike }
interface PannerNodeLike extends AudioNodeLike { pan: AudioParamLike }
interface OscillatorNodeLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}
interface BiquadNodeLike extends AudioNodeLike { type: string; frequency: AudioParamLike; Q: AudioParamLike }
interface AudioBufferLike { getChannelData(channel: number): Float32Array }
interface BufferSourceLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  start(when?: number): void;
  stop(when?: number): void;
}
interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: AudioNodeLike;
  resume(): Promise<void>;
  close(): Promise<void>;
  createGain(): GainNodeLike;
  createStereoPanner(): PannerNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadNodeLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): BufferSourceLike;
}
type AudioContextCtor = new () => AudioContextLike;

export interface SongPlayer {
  play(song: Song, fromTick: number): void;
  stop(): void;
  isPlaying(): boolean;
  subscribe(listener: (tick: number | null) => void): () => void;
  dispose(): void;
}

const LOOKAHEAD_SECONDS = 0.2;
const SCHEDULER_INTERVAL_MS = 40;
const TICK_INTERVAL_MS = 33;

type Family = "piano" | "pluck" | "organ" | "strings" | "lead" | "bass";

interface VoiceSpec {
  wave: string;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  cutoff: number;
  detune: boolean;
}

const VOICES: Record<Family, VoiceSpec> = {
  piano: { wave: "triangle", attack: 0.005, decay: 0.5, sustain: 0.25, release: 0.25, cutoff: 6000, detune: false },
  pluck: { wave: "sawtooth", attack: 0.003, decay: 0.25, sustain: 0.12, release: 0.12, cutoff: 3000, detune: false },
  organ: { wave: "square", attack: 0.01, decay: 0.05, sustain: 0.8, release: 0.08, cutoff: 2500, detune: false },
  strings: { wave: "sawtooth", attack: 0.12, decay: 0.2, sustain: 0.75, release: 0.35, cutoff: 3500, detune: true },
  lead: { wave: "sawtooth", attack: 0.02, decay: 0.1, sustain: 0.7, release: 0.15, cutoff: 5000, detune: true },
  bass: { wave: "sawtooth", attack: 0.008, decay: 0.2, sustain: 0.55, release: 0.1, cutoff: 900, detune: false },
};

export function familyForProgram(program: number): Family {
  if (program <= 7) return "piano";
  if (program <= 15) return "pluck"; // chromatic percussion
  if (program <= 23) return "organ";
  if (program <= 31) return "pluck"; // guitars
  if (program <= 39) return "bass";
  if (program <= 55) return "strings";
  if (program <= 79) return "lead"; // brass, reeds, pipes
  if (program <= 87) return "lead";
  if (program <= 103) return "strings"; // pads, effects
  if (program <= 111) return "pluck"; // ethnic
  return "pluck";
}

interface ScheduledNote {
  tick: number;
  endTick: number;
  pitch: number;
  velocity: number;
  track: Track;
  chain: GainNodeLike;
}

interface Session {
  ctx: AudioContextLike;
  master: GainNodeLike;
  startAt: number;
  startSeconds: number;
  fromTick: number;
  map: TempoMap;
  events: ScheduledNote[];
  next: number;
  endSeconds: number;
  noise: AudioBufferLike;
  schedulerTimer: ReturnType<typeof setInterval>;
  tickTimer: ReturnType<typeof setInterval>;
}

function audibleTracks(song: Song): Track[] {
  const anySolo = song.tracks.some((t) => t.solo);
  return song.tracks.filter((t) => (anySolo ? t.solo : !t.mute));
}

function makeNoise(ctx: AudioContextLike): AudioBufferLike {
  const length = Math.floor(ctx.sampleRate * 1);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = seed / 0x80000000 - 1;
  }
  return buffer;
}

function midiToFreq(pitch: number): number {
  return 440 * Math.pow(2, (pitch - 69) / 12);
}

function playMelodic(s: Session, ev: ScheduledNote, when: number, duration: number): void {
  const { ctx } = s;
  const spec = VOICES[familyForProgram(ev.track.program)];
  const peak = Math.max(0.0001, (ev.velocity / 127) * 0.28);
  const sustainLevel = peak * spec.sustain;
  const env = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = Math.min(spec.cutoff + ev.pitch * 20, 12000);
  filter.Q.value = 0.7;
  const end = when + Math.max(0.03, duration);
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(peak, when + spec.attack);
  const decayEnd = Math.min(when + spec.attack + spec.decay, end);
  env.gain.linearRampToValueAtTime(decayEnd >= end ? peak : sustainLevel, Math.max(decayEnd, when + spec.attack + 0.001));
  env.gain.setTargetAtTime(0, end, spec.release / 3);
  const stopAt = end + spec.release * 2;
  const freq = midiToFreq(ev.pitch);
  const oscillators = spec.detune ? [-6, 6] : [0];
  for (const cents of oscillators) {
    const osc = ctx.createOscillator();
    osc.type = spec.wave;
    osc.frequency.value = freq * Math.pow(2, cents / 1200);
    osc.connect(filter);
    osc.start(when);
    osc.stop(stopAt);
  }
  filter.connect(env);
  env.connect(ev.chain);
}

function noiseHit(s: Session, ev: ScheduledNote, when: number, length: number, filterType: string, freq: number, level: number): void {
  const { ctx } = s;
  const src = ctx.createBufferSource();
  src.buffer = s.noise;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.value = freq;
  filter.Q.value = 0.8;
  const env = ctx.createGain();
  const peak = level * (ev.velocity / 127);
  env.gain.setValueAtTime(peak, when);
  env.gain.setTargetAtTime(0, when, length / 4);
  src.connect(filter);
  filter.connect(env);
  env.connect(ev.chain);
  src.start(when);
  src.stop(when + length * 1.5);
}

function toneHit(s: Session, ev: ScheduledNote, when: number, fromHz: number, toHz: number, length: number, level: number): void {
  const { ctx } = s;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(fromHz, when);
  osc.frequency.exponentialRampToValueAtTime(toHz, when + length * 0.6);
  const env = ctx.createGain();
  const peak = level * (ev.velocity / 127);
  env.gain.setValueAtTime(peak, when);
  env.gain.setTargetAtTime(0, when, length / 4);
  osc.connect(env);
  env.connect(ev.chain);
  osc.start(when);
  osc.stop(when + length * 1.5);
}

function playDrum(s: Session, ev: ScheduledNote, when: number): void {
  const p = ev.pitch;
  if (p === 35 || p === 36) toneHit(s, ev, when, 150, 45, 0.3, 0.9);
  else if (p === 38 || p === 40) { noiseHit(s, ev, when, 0.18, "highpass", 1500, 0.5); toneHit(s, ev, when, 220, 120, 0.1, 0.4); }
  else if (p === 37 || p === 39) noiseHit(s, ev, when, 0.06, "bandpass", 2000, 0.5);
  else if (p === 42 || p === 44) noiseHit(s, ev, when, 0.05, "highpass", 7000, 0.3);
  else if (p === 46) noiseHit(s, ev, when, 0.3, "highpass", 7000, 0.3);
  else if (p === 41 || p === 43 || p === 45 || p === 47 || p === 48 || p === 50) {
    const base = 80 + (p - 41) * 18;
    toneHit(s, ev, when, base * 1.6, base, 0.3, 0.7);
  } else if (p === 49 || p === 57) noiseHit(s, ev, when, 0.9, "highpass", 5000, 0.35);
  else if (p === 51 || p === 53 || p === 59) noiseHit(s, ev, when, 0.5, "highpass", 8000, 0.25);
  else toneHit(s, ev, when, 1800, 1200, 0.04, 0.3);
}

function getContextCtor(): AudioContextCtor | null {
  const g = globalThis as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

export function createSongPlayer(): SongPlayer {
  let ctx: AudioContextLike | null = null;
  let session: Session | null = null;
  let disposed = false;
  const listeners = new Set<(tick: number | null) => void>();

  const emit = (tick: number | null): void => {
    for (const l of [...listeners]) {
      try { l(tick); } catch { /* a listener must not break playback */ }
    }
  };

  const teardown = (): void => {
    const s = session;
    if (!s) return;
    session = null;
    clearInterval(s.schedulerTimer);
    clearInterval(s.tickTimer);
    try {
      s.master.gain.cancelScheduledValues(s.ctx.currentTime);
      s.master.gain.setValueAtTime(0, s.ctx.currentTime);
      s.master.disconnect();
    } catch { /* already torn down */ }
  };

  const currentTick = (s: Session): number => {
    const seconds = s.startSeconds + Math.max(0, s.ctx.currentTime - s.startAt);
    return Math.max(s.fromTick, Math.round(secondsToTick(s.map, seconds)));
  };

  const pump = (s: Session): void => {
    const horizon = s.ctx.currentTime + LOOKAHEAD_SECONDS;
    while (s.next < s.events.length) {
      const ev = s.events[s.next]!;
      const evSeconds = tickToSeconds(s.map, Math.max(ev.tick, s.fromTick));
      const when = s.startAt + (evSeconds - s.startSeconds);
      if (when > horizon) break;
      s.next++;
      const endSeconds = tickToSeconds(s.map, ev.endTick);
      const duration = endSeconds - Math.max(evSeconds, tickToSeconds(s.map, ev.tick));
      const at = Math.max(when, s.ctx.currentTime);
      if (ev.track.isDrums) playDrum(s, ev, at);
      else playMelodic(s, ev, at, duration);
    }
  };

  const stopInternal = (): void => {
    if (!session) return;
    teardown();
    emit(null);
  };

  return {
    play(song, fromTick) {
      if (disposed) return;
      stopInternal();
      const Ctor = getContextCtor();
      if (!Ctor) return;
      if (!ctx) ctx = new Ctor();
      const c = ctx;
      if (c.state === "suspended") void c.resume().catch(() => undefined);

      const map = buildTempoMap(song.tempos);
      const start = Math.max(0, Math.floor(fromTick));
      const master = c.createGain();
      master.gain.value = 0.8;
      master.connect(c.destination);

      const events: ScheduledNote[] = [];
      let lastEnd = 0;
      for (const track of audibleTracks(song)) {
        const chain = c.createGain();
        chain.gain.value = Math.pow(track.volume / 127, 1.5);
        const pan = c.createStereoPanner();
        pan.pan.value = Math.max(-1, Math.min(1, (track.pan - 64) / 63));
        chain.connect(pan);
        pan.connect(master);
        for (const n of track.notes) {
          const endTick = n.tick + n.duration;
          if (endTick <= start) continue;
          events.push({ tick: n.tick, endTick, pitch: n.pitch, velocity: n.velocity, track, chain });
          if (endTick > lastEnd) lastEnd = endTick;
        }
      }
      events.sort((a, b) => Math.max(a.tick, start) - Math.max(b.tick, start) || a.pitch - b.pitch);

      const barTicks = PPQ * 4 * (song.timeSignature.numerator / song.timeSignature.denominator);
      const endSeconds = tickToSeconds(map, Math.max(lastEnd, start) + barTicks);
      const startSeconds = tickToSeconds(map, start);
      const startAt = c.currentTime + 0.06;

      const s: Session = {
        ctx: c, master, startAt, startSeconds, fromTick: start, map, events, next: 0, endSeconds,
        noise: makeNoise(c),
        schedulerTimer: setInterval(() => undefined, 1 << 30),
        tickTimer: setInterval(() => undefined, 1 << 30),
      };
      clearInterval(s.schedulerTimer);
      clearInterval(s.tickTimer);
      s.schedulerTimer = setInterval(() => {
        if (session !== s) return;
        pump(s);
      }, SCHEDULER_INTERVAL_MS);
      s.tickTimer = setInterval(() => {
        if (session !== s) return;
        const seconds = s.startSeconds + Math.max(0, s.ctx.currentTime - s.startAt);
        if (seconds >= s.endSeconds) { stopInternal(); return; }
        emit(currentTick(s));
      }, TICK_INTERVAL_MS);
      session = s;
      pump(s);
      emit(start);
    },
    stop() { stopInternal(); },
    isPlaying() { return session !== null; },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      if (disposed) return;
      stopInternal();
      disposed = true;
      listeners.clear();
      const c = ctx;
      ctx = null;
      if (c) void c.close().catch(() => undefined);
    },
  };
}
