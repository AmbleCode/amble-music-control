import type { Operation, Song } from "../shared/song";

/**
 * Immediate local preview of an operation while the server round trip runs. Only edits whose
 * result the client can know exactly are previewed; the server snapshot always replaces it.
 */
export function previewOperation(song: Song, op: Operation): Song {
  const next = structuredClone(song);
  const track = "trackId" in op ? next.tracks.find((t) => t.id === op.trackId) : undefined;
  switch (op.type) {
    case "set_title": next.title = op.title; return next;
    case "set_tempo": if ((op.tick ?? 0) === 0) next.tempos[0] = { ...next.tempos[0], bpm: op.bpm }; return next;
    case "set_time_signature": next.timeSignature = { numerator: op.numerator, denominator: op.denominator }; return next;
    case "remove_track": next.tracks = next.tracks.filter((t) => t.id !== op.trackId); return next;
    case "set_track": {
      if (!track) return song;
      const { type: _type, trackId: _id, ...patch } = op;
      for (const [key, value] of Object.entries(patch)) if (value !== undefined) (track as unknown as Record<string, unknown>)[key] = value;
      return next;
    }
    case "update_notes": {
      if (!track) return song;
      for (const patch of op.notes) {
        const note = track.notes.find((n) => n.id === patch.id);
        if (note) Object.assign(note, Object.fromEntries(Object.entries(patch).filter(([k, v]) => k !== "id" && v !== undefined)));
      }
      return next;
    }
    case "remove_notes": {
      if (!track) return song;
      const gone = new Set(op.noteIds);
      track.notes = track.notes.filter((n) => !gone.has(n.id));
      return next;
    }
    default: return song;
  }
}
