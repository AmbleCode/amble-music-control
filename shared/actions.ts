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
    description: `Read the shared song for this workspace: revision, title, tempos, time signatures, loop and every track with its notes and events (controllers, pitch bend, instrument changes, lyrics). Positions are in ticks (${PPQ} per quarter note; a 4/4 bar is ${PPQ * 4}). Pitch is MIDI 0-127 (60 is middle C). Use the revision for edits.`,
  },
});

const OPERATIONS = [
  "Song: set_title{title}; new_song; import_midi{data: base64 .mid file, replaces the song}; set_tempo{bpm,tick?}; add_tempos{points:[{tick,bpm}]}; remove_tempos{ticks}; draw_tempo{from,to,step,startBpm,endBpm,curve?}",
  "Time: set_time_signature{numerator,denominator,tick?}; remove_time_signature{tick}; move_time_signature{from,to}; fill_incomplete_bar{tick}; delete_incomplete_bar{tick}; insert_time{tick,length}; delete_time{start,end}; set_loop{start,end}; clear_loop",
  `Tracks (max ${MAX_TRACKS}): add_track{name?,program?,isDrums?,channel?}; remove_track{trackId}; duplicate_track{trackId}; move_track{trackId,index}; set_track{trackId,name?,program?,channel?,isDrums?,volume?,pan?,mute?,solo?,color?}`,
  "Notes: add_notes{trackId,notes:[{tick,duration,pitch,velocity?}]}; update_notes{trackId,notes:[{id,...}]}; remove_notes{trackId,noteIds}; clear_track{trackId}; replace_track_notes{trackId,notes}. The next four take trackId and optionally noteIds, start, end (notes starting in the range): transpose{semitones}; quantize{grid}; humanize{timing,duration,velocity,seed?}; set_velocity{mode: replace|add|multiply,value}",
  "Events {tick,type: controller|pitchBend|program|lyric,controller?,value,text?} (pitch bend 0-16383, centre 8192; CC 1 modulation, 7 volume, 10 pan, 11 expression, 64 hold): add_events{trackId,events}; update_events{trackId,events:[{id,...}]}; remove_events{trackId,eventIds}; draw_events{trackId,kind: controller|pitchBend,controller?,from,to,step,startValue,endValue,curve?: linear|easeIn|easeOut}",
  "Ranges: copy_range{trackIds,start,end,toTick,trackOffset?,move?}; delete_range{trackIds,start,end}",
  "batch{operations:[...]} applies several of these as one undo step.",
].join(". ");

export const applyMusicEdit = defineRpc({
  name: "apply_music_edit",
  input: scopeSchema.extend({ expectedRevision: z.number().int().min(1), operation: operationSchema }).strict(),
  output: snapshotSchema,
  agent: {
    title: "Edit the song",
    description: `Apply one edit to the shared song; supply the revision from get_music_editor. Put the edit in operation as {type, ...fields}. ${OPERATIONS} Drum tracks use General MIDI drum pitches (36 kick, 38 snare, 42 closed hat). Edits share undo history with the panel. On a revision conflict, read the song again.`,
    inputSchema: scopeSchema.extend({ expectedRevision: z.number().int().min(1), operation: agentOperation }).strict(),
  },
});

export const exportMusicMidi = defineRpc({
  name: "export_music_midi",
  input: scopeSchema,
  output: z.strictObject({ fileName: z.string(), data: z.string() }),
  agent: { title: "Export the song as MIDI", description: "Return the shared song as a Standard MIDI File, base64 encoded, with a suggested file name." },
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
