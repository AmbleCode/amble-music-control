import { z } from "zod";

/** Ticks per quarter note. Signal uses 480; keeping it makes MIDI import/export lossless. */
export const PPQ = 480;
export const MUSIC_EDITOR_SCHEMA_VERSION = 1;
export const MAX_TRACKS = 32;
export const MAX_NOTES_PER_TRACK = 20000;
export const MAX_HISTORY = 100;
export const MAX_TICKS = PPQ * 4 * 1024;

export const noteSchema = z.strictObject({
  id: z.string().min(1).max(64),
  tick: z.number().int().min(0).max(MAX_TICKS),
  duration: z.number().int().min(1).max(MAX_TICKS),
  pitch: z.number().int().min(0).max(127),
  velocity: z.number().int().min(1).max(127),
});
export type Note = z.infer<typeof noteSchema>;

export const trackSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  /** General MIDI program 0-127; channel 9 (drums) is chosen with isDrums. */
  program: z.number().int().min(0).max(127),
  isDrums: z.boolean(),
  volume: z.number().int().min(0).max(127),
  pan: z.number().int().min(0).max(127),
  mute: z.boolean(),
  solo: z.boolean(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
  notes: z.array(noteSchema).max(MAX_NOTES_PER_TRACK),
});
export type Track = z.infer<typeof trackSchema>;

export const tempoChangeSchema = z.strictObject({
  tick: z.number().int().min(0).max(MAX_TICKS),
  bpm: z.number().min(20).max(400),
});

export const songSchema = z.strictObject({
  title: z.string().max(120),
  tempos: z.array(tempoChangeSchema).min(1).max(512),
  timeSignature: z.strictObject({ numerator: z.number().int().min(1).max(32), denominator: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16), z.literal(32)]) }),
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

export function defaultSong(): Song {
  return {
    title: "Untitled song",
    tempos: [{ tick: 0, bpm: 120 }],
    timeSignature: { numerator: 4, denominator: 4 },
    tracks: [
      { id: "t1", name: "Piano", program: 0, isDrums: false, volume: 100, pan: 64, mute: false, solo: false, color: null, notes: [] },
    ],
  };
}

const id = z.string().min(1).max(64);
const noteInput = z.strictObject({ tick: noteSchema.shape.tick, duration: noteSchema.shape.duration, pitch: noteSchema.shape.pitch, velocity: noteSchema.shape.velocity.optional() });
const notePatch = z.strictObject({ id, tick: noteSchema.shape.tick.optional(), duration: noteSchema.shape.duration.optional(), pitch: noteSchema.shape.pitch.optional(), velocity: noteSchema.shape.velocity.optional() });

export const operationSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("set_title"), title: z.string().max(120) }),
  z.strictObject({ type: z.literal("set_tempo"), bpm: z.number().min(20).max(400), tick: z.number().int().min(0).max(MAX_TICKS).optional() }),
  z.strictObject({ type: z.literal("set_time_signature"), numerator: z.number().int().min(1).max(32), denominator: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16), z.literal(32)]) }),
  z.strictObject({ type: z.literal("add_track"), name: z.string().min(1).max(80).optional(), program: z.number().int().min(0).max(127).optional(), isDrums: z.boolean().optional() }),
  z.strictObject({ type: z.literal("remove_track"), trackId: id }),
  z.strictObject({ type: z.literal("set_track"), trackId: id, name: z.string().min(1).max(80).optional(), program: z.number().int().min(0).max(127).optional(), volume: z.number().int().min(0).max(127).optional(), pan: z.number().int().min(0).max(127).optional(), mute: z.boolean().optional(), solo: z.boolean().optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional() }),
  z.strictObject({ type: z.literal("add_notes"), trackId: id, notes: z.array(noteInput).min(1).max(2000) }),
  z.strictObject({ type: z.literal("update_notes"), trackId: id, notes: z.array(notePatch).min(1).max(2000) }),
  z.strictObject({ type: z.literal("remove_notes"), trackId: id, noteIds: z.array(id).min(1).max(2000) }),
  z.strictObject({ type: z.literal("clear_track"), trackId: id }),
  z.strictObject({ type: z.literal("transpose"), trackId: id, semitones: z.number().int().min(-48).max(48), noteIds: z.array(id).max(2000).optional() }),
  z.strictObject({ type: z.literal("quantize"), trackId: id, grid: z.number().int().min(1).max(PPQ * 4), noteIds: z.array(id).max(2000).optional() }),
  z.strictObject({ type: z.literal("replace_track_notes"), trackId: id, notes: z.array(noteInput).max(5000) }),
]);
export type Operation = z.infer<typeof operationSchema>;
