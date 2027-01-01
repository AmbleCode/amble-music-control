/** Web Audio sound engine shared by live playback, key previews and the WAV export. */
import { findZones, type SfZone, type SoundFont } from "./sf2";

// The project builds without the DOM lib; Web Audio objects are typed loosely in this module.
export type AudioCtx = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Node = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface SynthSettings { master: number; reverb: number; chorus: number; delay: number; maxVoices: number }
export const DEFAULT_SYNTH: SynthSettings = { master: 1, reverb: 1, chorus: 1, delay: 1, maxVoices: 128 };

/** One track's signal path and the controls that change under it. */
export interface Channel {
  input: Node; volume: Node; expression: Node; mute: Node; pan: Node;
  /** Cents added to every voice: pitch bend. */
  bend: Node;
  /** Cents of vibrato: the modulation wheel. */
  modulation: Node;
  reverb: Node; chorus: Node; delay: Node;
}

export interface Synth {
  ctx: AudioCtx;
  channel(): Channel;
  /** Returns a function that releases the note at the given time. */
  start(channel: Channel, note: { pitch: number; velocity: number; program: number; bank?: number; isDrums: boolean }, when: number): (releaseAt: number) => void;
  click(when: number, accent: boolean): void;
  apply(settings: SynthSettings): void;
  silence(): void;
  dispose(): void;
}

const midiToFreq = (pitch: number) => 440 * Math.pow(2, (pitch - 69) / 12);

interface VoiceSpec { wave: string; attack: number; decay: number; sustain: number; release: number; cutoff: number; detune: boolean }
const VOICES: Record<string, VoiceSpec> = {
  piano: { wave: "triangle", attack: 0.005, decay: 0.5, sustain: 0.25, release: 0.25, cutoff: 6000, detune: false },
  pluck: { wave: "sawtooth", attack: 0.003, decay: 0.25, sustain: 0.12, release: 0.12, cutoff: 3000, detune: false },
  organ: { wave: "square", attack: 0.01, decay: 0.05, sustain: 0.8, release: 0.08, cutoff: 2500, detune: false },
  strings: { wave: "sawtooth", attack: 0.12, decay: 0.2, sustain: 0.75, release: 0.35, cutoff: 3500, detune: true },
  lead: { wave: "sawtooth", attack: 0.02, decay: 0.1, sustain: 0.7, release: 0.15, cutoff: 5000, detune: true },
  bass: { wave: "sawtooth", attack: 0.008, decay: 0.2, sustain: 0.55, release: 0.1, cutoff: 900, detune: false },
};

export function familyForProgram(program: number): string {
  if (program <= 7) return "piano";
  if (program <= 15) return "pluck"; // chromatic percussion
  if (program <= 23) return "organ";
  if (program <= 31) return "pluck"; // guitars
  if (program <= 39) return "bass";
  if (program <= 55) return "strings";
  if (program <= 87) return "lead"; // brass, reeds, pipes, leads
  if (program <= 103) return "strings"; // pads, effects
  return "pluck";
}

function noiseBuffer(ctx: AudioCtx, seconds: number, decay: number) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let seed = 12345 + channel * 7919;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 0x80000000 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return buffer;
}

export function createSynth(ctx: AudioCtx, font: () => SoundFont | null, initial: SynthSettings): Synth {
  let settings = initial;
  const master = ctx.createGain();
  master.connect(ctx.destination);

  // Effect buses, fed by each channel's send (CC 91 reverb, 93 chorus, 94 delay).
  const reverbIn = ctx.createGain(), reverbOut = ctx.createGain(), convolver = ctx.createConvolver();
  convolver.buffer = noiseBuffer(ctx, 1.8, 3);
  reverbIn.connect(convolver); convolver.connect(reverbOut); reverbOut.connect(master);

  const chorusIn = ctx.createGain(), chorusOut = ctx.createGain(), chorusDelay = ctx.createDelay(1), lfo = ctx.createOscillator(), depth = ctx.createGain();
  chorusDelay.delayTime.value = 0.018; lfo.frequency.value = 0.8; depth.gain.value = 0.004;
  lfo.connect(depth); depth.connect(chorusDelay.delayTime); lfo.start();
  chorusIn.connect(chorusDelay); chorusDelay.connect(chorusOut); chorusOut.connect(master);

  const delayIn = ctx.createGain(), delayOut = ctx.createGain(), delay = ctx.createDelay(2), feedback = ctx.createGain();
  delay.delayTime.value = 0.34; feedback.gain.value = 0.35;
  delayIn.connect(delay); delay.connect(feedback); feedback.connect(delay); delay.connect(delayOut); delayOut.connect(master);

  const apply = (next: SynthSettings) => {
    settings = next;
    master.gain.value = 0.8 * next.master;
    reverbOut.gain.value = 0.6 * next.reverb;
    chorusOut.gain.value = next.chorus;
    delayOut.gain.value = next.delay;
  };
  apply(initial);

  const drumNoise = noiseBuffer(ctx, 1, 0);
  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 5.5;
  vibrato.start();
  const channels: Channel[] = [];
  /** Sounding voices, oldest first, so the voice limit can end the oldest one. */
  let voices: { end: number; kill(at: number): void }[] = [];
  const buffers = new WeakMap<SfZone, Node>();

  const channel = (): Channel => {
    const input = ctx.createGain(), volume = ctx.createGain(), expression = ctx.createGain(), mute = ctx.createGain(), pan = ctx.createStereoPanner();
    input.connect(volume); volume.connect(expression); expression.connect(mute); mute.connect(pan); pan.connect(master);
    const send = (bus: Node, level: number) => { const g = ctx.createGain(); g.gain.value = level; pan.connect(g); g.connect(bus); return g; };
    const bend = ctx.createConstantSource();
    bend.offset.value = 0;
    bend.start();
    const modulation = ctx.createGain();
    modulation.gain.value = 0;
    vibrato.connect(modulation);
    const out = { input, volume, expression, mute, pan, bend, modulation, reverb: send(reverbIn, 40 / 127), chorus: send(chorusIn, 0), delay: send(delayIn, 0) };
    channels.push(out);
    return out;
  };

  const register = (end: number, sources: Node[], env: Node) => {
    const voice = { end, kill(at: number) { env.gain.cancelScheduledValues(at); env.gain.setTargetAtTime(0, at, 0.01); for (const s of sources) try { s.stop(at + 0.08); } catch { /* already stopped */ } } };
    voices = voices.filter((v) => v.end > ctx.currentTime);
    voices.push(voice);
    while (voices.length > settings.maxVoices) voices.shift()!.kill(ctx.currentTime);
    return voice;
  };
  const pitched = (source: Node, target: Channel) => {
    target.bend.connect(source.detune);
    target.modulation.connect(source.detune);
  };

  /** Sustaining voices run until released; the returned function sets when. */
  const releaser = (env: Node, sources: Node[], when: number, release: number) => {
    const voice = register(Infinity, sources, env);
    return (releaseAt: number) => {
      const at = Math.max(releaseAt, when + 0.03);
      env.gain.setTargetAtTime(0, at, Math.max(0.005, release / 3));
      voice.end = at + release * 2;
      for (const s of sources) try { s.stop(voice.end); } catch { /* already stopped */ }
    };
  };

  const sampled = (target: Channel, zones: SfZone[], pitch: number, velocity: number, when: number, isDrums: boolean) => {
    const releases = zones.slice(0, 4).map((zone) => {
      let buffer = buffers.get(zone);
      const data = font()!.samples;
      if (!buffer) {
        const length = Math.max(1, Math.min(data.length, zone.end) - zone.start);
        buffer = ctx.createBuffer(1, length, Math.min(96000, Math.max(8000, zone.sampleRate)));
        const out = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) out[i] = data[zone.start + i] / 32768;
        buffers.set(zone, buffer);
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = Math.pow(2, ((pitch - zone.rootKey) * zone.scale + zone.tune) / 1200);
      if (zone.loop && zone.loopEnd > zone.loopStart) {
        source.loop = true;
        source.loopStart = (zone.loopStart - zone.start) / zone.sampleRate;
        source.loopEnd = (zone.loopEnd - zone.start) / zone.sampleRate;
      }
      pitched(source, target);
      const env = ctx.createGain(), panner = ctx.createStereoPanner();
      panner.pan.value = zone.pan;
      const peak = Math.max(0.0001, Math.pow(velocity / 127, 2) * zone.gain * 0.6);
      const attackEnd = when + Math.max(0.002, zone.attack);
      env.gain.setValueAtTime(0, when);
      env.gain.linearRampToValueAtTime(peak, attackEnd);
      env.gain.setTargetAtTime(peak * zone.sustain, attackEnd + zone.hold, Math.max(0.005, zone.decay / 4));
      source.connect(env); env.connect(panner); panner.connect(target.input);
      source.start(when);
      return releaser(env, [source], when, isDrums ? Math.max(zone.release, 0.4) : zone.release);
    });
    return (at: number) => releases.forEach((r) => r(at));
  };

  const oscillator = (target: Channel, program: number, pitch: number, velocity: number, when: number) => {
    const spec = VOICES[familyForProgram(program)];
    const peak = Math.max(0.0001, (velocity / 127) * 0.28);
    const env = ctx.createGain(), filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = Math.min(spec.cutoff + pitch * 20, 12000);
    filter.Q.value = 0.7;
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + spec.attack);
    env.gain.setTargetAtTime(peak * spec.sustain, when + spec.attack, Math.max(0.01, spec.decay / 3));
    const sources = (spec.detune ? [-6, 6] : [0]).map((cents) => {
      const osc = ctx.createOscillator();
      osc.type = spec.wave;
      osc.frequency.value = midiToFreq(pitch);
      osc.detune.value = cents;
      pitched(osc, target);
      osc.connect(filter);
      osc.start(when);
      return osc;
    });
    filter.connect(env); env.connect(target.input);
    return releaser(env, sources, when, spec.release);
  };

  /** One-shot percussion built from noise and sine sweeps. */
  const drum = (target: Channel, pitch: number, velocity: number, when: number) => {
    const level = velocity / 127;
    const hit = (source: Node, filter: Node | null, peak: number, length: number) => {
      const env = ctx.createGain();
      env.gain.setValueAtTime(peak * level, when);
      env.gain.setTargetAtTime(0, when, length / 4);
      if (filter) { source.connect(filter); filter.connect(env); } else source.connect(env);
      env.connect(target.input);
      source.start(when);
      source.stop(when + length * 1.5);
      register(when + length * 1.5, [source], env);
    };
    const noise = (length: number, type: string, frequency: number, peak: number) => {
      const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
      source.buffer = drumNoise; filter.type = type; filter.frequency.value = frequency; filter.Q.value = 0.8;
      hit(source, filter, peak, length);
    };
    const tone = (from: number, to: number, length: number, peak: number) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(from, when);
      osc.frequency.exponentialRampToValueAtTime(to, when + length * 0.6);
      hit(osc, null, peak, length);
    };
    if (pitch === 35 || pitch === 36) tone(150, 45, 0.3, 0.9);
    else if (pitch === 38 || pitch === 40) { noise(0.18, "highpass", 1500, 0.5); tone(220, 120, 0.1, 0.4); }
    else if (pitch === 37 || pitch === 39) noise(0.06, "bandpass", 2000, 0.5);
    else if (pitch === 42 || pitch === 44) noise(0.05, "highpass", 7000, 0.3);
    else if (pitch === 46) noise(0.3, "highpass", 7000, 0.3);
    else if ([41, 43, 45, 47, 48, 50].includes(pitch)) { const base = 80 + (pitch - 41) * 18; tone(base * 1.6, base, 0.3, 0.7); }
    else if (pitch === 49 || pitch === 57) noise(0.9, "highpass", 5000, 0.35);
    else if (pitch === 51 || pitch === 53 || pitch === 59) noise(0.5, "highpass", 8000, 0.25);
    else tone(1800, 1200, 0.04, 0.3);
    return () => undefined;
  };

  return {
    ctx,
    channel,
    start(target, note, when) {
      const loaded = font();
      if (loaded) {
        // A bank the SoundFont lacks falls back to the standard one.
        let zones = findZones(loaded, note.isDrums ? 128 : (note.bank ?? 0), note.program, note.pitch, note.velocity);
        if (!zones.length && !note.isDrums && note.bank) zones = findZones(loaded, 0, note.program, note.pitch, note.velocity);
        if (zones.length) return sampled(target, zones, note.pitch, note.velocity, when, note.isDrums);
      }
      return note.isDrums ? drum(target, note.pitch, note.velocity, when) : oscillator(target, note.program, note.pitch, note.velocity, when);
    },
    click(when, accent) {
      const osc = ctx.createOscillator(), env = ctx.createGain();
      osc.frequency.value = accent ? 1600 : 1100;
      env.gain.setValueAtTime(0.35, when);
      env.gain.setTargetAtTime(0, when, 0.012);
      osc.connect(env); env.connect(master);
      osc.start(when); osc.stop(when + 0.08);
      register(when + 0.08, [osc], env);
    },
    apply,
    silence() {
      for (const v of voices) v.kill(ctx.currentTime);
      voices = [];
    },
    dispose() {
      for (const c of channels) try { c.pan.disconnect(); c.bend.stop(); } catch { /* closed */ }
      try { master.disconnect(); lfo.stop(); vibrato.stop(); } catch { /* closed */ }
    },
  };
}
