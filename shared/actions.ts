import { defineRpc } from "@amble/plugin";
import { z } from "zod";
import { operationSchema, snapshotSchema, PPQ, MAX_TRACKS } from "./song";

export const scopeSchema = z.strictObject({
  projectId: z.string().min(1).max(200),
  workspaceId: z.string().min(1).max(200),
});

const agentOperation = z.looseObject({ type: z.string() });

export const getMusicEditor = defineRpc({
  name: "get_music_editor",
  input: scopeSchema,
  output: snapshotSchema,
  agent: {
    title: "Inspect the music editor",
    description: `Read the shared song for this workspace: revision, title, tempo, time signature and every track with its notes. Positions are in ticks (${PPQ} per quarter note; a 4/4 bar is ${PPQ * 4}). Pitch is MIDI 0-127 (60 is middle C). Use the revision for edits.`,
  },
});

export const applyMusicEdit = defineRpc({
  name: "apply_music_edit",
  input: scopeSchema.extend({ expectedRevision: z.number().int().min(1), operation: operationSchema }).strict(),
  output: snapshotSchema,
  agent: {
    title: "Edit the song",
    description: `Apply one edit to the shared song; supply the revision from get_music_editor. Operations: set_title{title}; set_tempo{bpm,tick?}; set_time_signature{numerator,denominator}; add_track{name?,program?,isDrums?} (max ${MAX_TRACKS}); remove_track{trackId}; set_track{trackId,name?,program?,volume?,pan?,mute?,solo?,color?}; add_notes{trackId,notes:[{tick,duration,pitch,velocity?}]}; update_notes{trackId,notes:[{id,...}]}; remove_notes{trackId,noteIds}; clear_track{trackId}; transpose{trackId,semitones,noteIds?}; quantize{trackId,grid,noteIds?}; replace_track_notes{trackId,notes}. Drum tracks use General MIDI drum pitches (36 kick, 38 snare, 42 closed hat). Edits share undo history with the panel. On a revision conflict, read the song again.`,
    inputSchema: scopeSchema.extend({ expectedRevision: z.number().int().min(1), operation: agentOperation }).strict(),
  },
});

export const undoMusicEdit = defineRpc({
  name: "undo_music_edit",
  input: scopeSchema.extend({ expectedRevision: z.number().int().min(1) }).strict(),
  output: snapshotSchema,
  agent: { title: "Undo the last song edit", description: "Undo one edit in the shared song history (panel and agent edits share it). Supply the current revision." },
});

export const redoMusicEdit = defineRpc({
  name: "redo_music_edit",
  input: scopeSchema.extend({ expectedRevision: z.number().int().min(1) }).strict(),
  output: snapshotSchema,
  agent: { title: "Redo the next song edit", description: "Redo one undone edit in the shared song history. Supply the current revision." },
});
