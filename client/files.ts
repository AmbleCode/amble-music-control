/** New, open, save and export. The song itself is saved on the host after every edit; these move MIDI and audio files. */
import { useCallback, useRef, useState } from "react";
import { MAX_MIDI_BYTES, midiToSong, songToMidi } from "../shared/midi";
import { encodeBase64 } from "../shared/operations";
import { renderAudio, type AudioFormat } from "./audio/render";
import type { Editor } from "./editor";
import { canPickSaveFile, download, pickFile, saveFile } from "./platform";

export function useFiles(editor: Editor) {
  const { api, song, apply, stopPlayback, clearSelection, setNotice, font, preferences, seek } = editor;
  const handle = useRef<unknown>(null);
  const [exporting, setExporting] = useState(false);
  const fileName = (extension: string) => `${(song.title || "song").replace(/[\\/:*?"<>|]+/g, "-").trim() || "song"}.${extension}`;

  const replace = useCallback(() => { stopPlayback(); clearSelection(); seek(0); }, [clearSelection, seek, stopPlayback]);

  /** Replaces the song with a MIDI file. Undo brings the old song back, so nothing is asked. */
  const load = useCallback((name: string, data: ArrayBuffer, fileHandle: unknown) => {
    if (data.byteLength > MAX_MIDI_BYTES) { setNotice("MUSIC_EDITOR_MIDI_TOO_LARGE"); return; }
    const bytes = new Uint8Array(data);
    try {
      midiToSong(bytes);
    } catch (error) {
      setNotice((error as Error).message);
      return;
    }
    replace();
    handle.current = fileHandle;
    const title = name.replace(/\.(mid|midi|smf)$/i, "").slice(0, 120);
    apply({ type: "batch", operations: [{ type: "import_midi", data: encodeBase64(bytes) }, ...(midiToSong(bytes).title ? [] : [{ type: "set_title" as const, title }])] });
  }, [apply, replace, setNotice]);

  return {
    exporting,
    load,
    newSong() { replace(); handle.current = null; api.apply({ type: "new_song" }); },
    async open() {
      const file = await pickFile([".mid", ".midi"]);
      if (file) load(file.name, file.data, file.handle);
    },
    async save() {
      if (!canPickSaveFile()) { download(fileName("mid"), songToMidi(song), "audio/midi"); return; }
      handle.current = (await saveFile(handle.current, fileName("mid"), songToMidi(song))) ?? handle.current;
    },
    async saveAs() {
      if (!canPickSaveFile()) { download(fileName("mid"), songToMidi(song), "audio/midi"); return; }
      handle.current = (await saveFile(null, fileName("mid"), songToMidi(song))) ?? handle.current;
    },
    downloadMidi() { download(fileName("mid"), songToMidi(song), "audio/midi"); },
    async exportAudio(format: AudioFormat) {
      setExporting(true);
      try {
        download(fileName(format), await renderAudio(format, song, font, preferences.synth), format === "mp3" ? "audio/mpeg" : "audio/wav");
      } catch (error) {
        setNotice((error as Error).message);
      } finally {
        setExporting(false);
      }
    },
  };
}
export type Files = ReturnType<typeof useFiles>;
