import { z } from "zod";

/** Ticks per quarter note. Signal uses 480; keeping it makes MIDI import/export lossless. */
export const PPQ = 480;
export const MAX_TRACKS = 32;
export const MAX_NOTES_PER_TRACK = 20000;
export const MAX_EVENTS_PER_TRACK = 20000;
export const MAX_HISTORY = 100;
export const MAX_TICKS = PPQ * 4 * 1024;
export const MAX_TEMPOS = 512;
export const MAX_TIME_SIGNATURES = 256;

const tick = z.number().int().min(0).max(MAX_TICKS);
const length = z.number().int().min(1).max(MAX_TICKS);
const midi7 = z.number().int().min(0).max(127);
const velocity = z.number().int().min(1).max(127);
const id = z.string().min(1).max(64);
const bpm = z.number().min(20).max(400);
const numerator = z.number().int().min(1).max(32);
const denominator = z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16), z.literal(32)]);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable();

export const noteSchema = z.strictObject({ id, tick, duration: length, pitch: midi7, velocity });
export type Note = z.infer<typeof noteSchema>;

export const EVENT_TYPES = ["controller", "pitchBend", "program", "lyric"] as const;
/** A change inside a track: a controller (CC) value, pitch bend (0-16383, centre 8192), instrument change or lyric syllable. */
export const trackEventSchema = z.strictObject({
  id,
  tick,
  type: z.enum(EVENT_TYPES),
  controller: midi7.optional(),
  value: z.number().int().min(0).max(16383),
  text: z.string().max(200).optional(),
});
export type TrackEvent = z.infer<typeof trackEventSchema>;

export const trackSchema = z.strictObject({
  id,
  name: z.string().min(1).max(80),
  /** General MIDI program 0-127 in effect from the start. */
  program: midi7,
  isDrums: z.boolean(),
  /** MIDI channel 0-15; omitted means assigned on export. 9 is the drum channel. */
  channel: z.number().int().min(0).max(15).optional(),
  volume: midi7,
  pan: midi7,
  mute: z.boolean(),
  solo: z.boolean(),
  color,
  notes: z.array(noteSchema).max(MAX_NOTES_PER_TRACK),
  events: z.array(trackEventSchema).max(MAX_EVENTS_PER_TRACK),
});
export type Track = z.infer<typeof trackSchema>;

export const tempoChangeSchema = z.strictObject({ tick, bpm });
export type TempoChange = z.infer<typeof tempoChangeSchema>;
export const timeSignatureSchema = z.strictObject({ tick, numerator, denominator });
export type TimeSignature = z.infer<typeof timeSignatureSchema>;
export const loopSchema = z.strictObject({ start: tick, end: tick }).nullable();

export const songSchema = z.strictObject({
  title: z.string().max(120),
  tempos: z.array(tempoChangeSchema).min(1).max(MAX_TEMPOS),
  timeSignatures: z.array(timeSignatureSchema).min(1).max(MAX_TIME_SIGNATURES),
  loop: loopSchema,
  tracks: z.array(trackSchema).max(MAX_TRACKS),
});
export type Song = z.infer<typeof songSchema>;

export const snapshotSchema = z.strictObject({
  revision: z.number().int().min(1),
  song: songSchema,
  canUndo: z.boolean(),
  canRedo: z.boolean(),
});
export type SongSnapshot = z.infer<typeof snapshotSchema>;

export function emptyTrack(trackId: string, name: string, patch: Partial<Track> = {}): Track {
  return { id: trackId, name, program: 0, isDrums: false, volume: 100, pan: 64, mute: false, solo: false, color: null, notes: [], events: [], ...patch };
}

export function defaultSong(): Song {
  return {
    title: "Untitled song",
    tempos: [{ tick: 0, bpm: 120 }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
    loop: null,
    tracks: [emptyTrack("t1", "Piano")],
  };
}

/** Reads a song saved by 0.1.0 (one `timeSignature`, no track events, no loop). */
export function migrateSong(raw: unknown): Song {
  const value = structuredClone(raw) as Record<string, unknown>;
  if (value.timeSignature) {
    value.timeSignatures = [{ tick: 0, ...(value.timeSignature as object) }];
    delete value.timeSignature;
  }
  value.loop ??= null;
  for (const t of (value.tracks ?? []) as Record<string, unknown>[]) t.events ??= [];
  return songSchema.parse(value);
}

const noteInput = z.strictObject({ id: id.optional(), tick, duration: length, pitch: midi7, velocity: velocity.optional() });
const notePatch = z.strictObject({ id, tick: tick.optional(), duration: length.optional(), pitch: midi7.optional(), velocity: velocity.optional() });
const eventInput = trackEventSchema.extend({ id: id.optional() }).strict();
const eventPatch = trackEventSchema.partial().extend({ id }).strict();
const curve = z.enum(["linear", "easeIn", "easeOut"]);
const noteScope = { trackId: id, noteIds: z.array(id).max(MAX_NOTES_PER_TRACK).optional(), start: tick.optional(), end: tick.optional() };
const trackIds = z.array(id).min(1).max(MAX_TRACKS);
const trackPatch = {
  name: z.string().min(1).max(80).optional(),
  program: midi7.optional(),
  isDrums: z.boolean().optional(),
  channel: z.number().int().min(0).max(15).optional(),
  volume: midi7.optional(),
  pan: midi7.optional(),
  mute: z.boolean().optional(),
  solo: z.boolean().optional(),
  color: color.optional(),
};

const singleOperations = [
  z.strictObject({ type: z.literal("set_title"), title: z.string().max(120) }),
  z.strictObject({ type: z.literal("new_song") }),
  z.strictObject({ type: z.literal("import_midi"), data: z.string().min(1).max(12_000_000) }),
  z.strictObject({ type: z.literal("set_tempo"), bpm, tick: tick.optional() }),
  z.strictObject({ type: z.literal("add_tempos"), points: z.array(tempoChangeSchema).min(1).max(MAX_TEMPOS) }),
  z.strictObject({ type: z.literal("remove_tempos"), ticks: z.array(tick).min(1).max(MAX_TEMPOS) }),
  z.strictObject({ type: z.literal("draw_tempo"), from: tick, to: tick, step: length, startBpm: bpm, endBpm: bpm, curve: curve.optional() }),
  z.strictObject({ type: z.literal("set_time_signature"), numerator, denominator, tick: tick.optional() }),
  z.strictObject({ type: z.literal("remove_time_signature"), tick }),
  z.strictObject({ type: z.literal("move_time_signature"), from: tick, to: tick }),
  z.strictObject({ type: z.literal("fill_incomplete_bar"), tick }),
  z.strictObject({ type: z.literal("delete_incomplete_bar"), tick }),
  z.strictObject({ type: z.literal("insert_time"), tick, length }),
  z.strictObject({ type: z.literal("delete_time"), start: tick, end: tick }),
  z.strictObject({ type: z.literal("set_loop"), start: tick, end: tick }),
  z.strictObject({ type: z.literal("clear_loop") }),
  z.strictObject({ type: z.literal("add_track"), id: id.optional(), ...trackPatch }),
  z.strictObject({ type: z.literal("remove_track"), trackId: id }),
  z.strictObject({ type: z.literal("duplicate_track"), trackId: id }),
  z.strictObject({ type: z.literal("move_track"), trackId: id, index: z.number().int().min(0).max(MAX_TRACKS - 1) }),
  z.strictObject({ type: z.literal("set_track"), trackId: id, ...trackPatch }),
  z.strictObject({ type: z.literal("add_notes"), trackId: id, notes: z.array(noteInput).min(1).max(5000) }),
  z.strictObject({ type: z.literal("update_notes"), trackId: id, notes: z.array(notePatch).min(1).max(5000) }),
  z.strictObject({ type: z.literal("remove_notes"), trackId: id, noteIds: z.array(id).min(1).max(MAX_NOTES_PER_TRACK) }),
  z.strictObject({ type: z.literal("clear_track"), trackId: id }),
  z.strictObject({ type: z.literal("replace_track_notes"), trackId: id, notes: z.array(noteInput).max(5000) }),
  z.strictObject({ type: z.literal("transpose"), semitones: z.number().int().min(-127).max(127), ...noteScope }),
  z.strictObject({ type: z.literal("quantize"), grid: z.number().int().min(1).max(PPQ * 4), ...noteScope }),
  z.strictObject({ type: z.literal("humanize"), timing: z.number().int().min(0).max(PPQ * 4), duration: z.number().int().min(0).max(PPQ * 4), velocity: midi7, seed: z.number().int().min(0).optional(), ...noteScope }),
  z.strictObject({ type: z.literal("set_velocity"), mode: z.enum(["replace", "add", "multiply"]), value: z.number().min(-127).max(127), ...noteScope }),
  z.strictObject({ type: z.literal("add_events"), trackId: id, events: z.array(eventInput).min(1).max(5000) }),
  z.strictObject({ type: z.literal("update_events"), trackId: id, events: z.array(eventPatch).min(1).max(5000) }),
  z.strictObject({ type: z.literal("remove_events"), trackId: id, eventIds: z.array(id).min(1).max(MAX_EVENTS_PER_TRACK) }),
  z.strictObject({ type: z.literal("draw_events"), trackId: id, kind: z.enum(["controller", "pitchBend"]), controller: midi7.optional(), from: tick, to: tick, step: length, startValue: z.number().int().min(0).max(16383), endValue: z.number().int().min(0).max(16383), curve: curve.optional() }),
  z.strictObject({ type: z.literal("copy_range"), trackIds, start: tick, end: tick, toTick: tick, trackOffset: z.number().int().min(-MAX_TRACKS).max(MAX_TRACKS).optional(), move: z.boolean().optional() }),
  z.strictObject({ type: z.literal("delete_range"), trackIds, start: tick, end: tick }),
] as const;

export const singleOperationSchema = z.discriminatedUnion("type", singleOperations);
export type SingleOperation = z.infer<typeof singleOperationSchema>;
export const operationSchema = z.discriminatedUnion("type", [
  ...singleOperations,
  /** Several edits that undo as one step. */
  z.strictObject({ type: z.literal("batch"), operations: z.array(singleOperationSchema).min(1).max(200) }),
]);
export type Operation = z.infer<typeof operationSchema>;
