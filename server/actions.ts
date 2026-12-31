import type { PluginServerContext } from "@amble/plugin/server";
import { applyMusicEdit, exportMusicMidi, getMusicEditor, redoMusicEdit, undoMusicEdit } from "../shared/actions";
import type { MusicEditorService } from "./service";

export function registerMusicEditorActions(server: Pick<PluginServerContext, "handle">, service: MusicEditorService): void {
  server.handle(getMusicEditor, (input) => service.snapshot(input));
  server.handle(applyMusicEdit, (input) => service.apply(input, input.expectedRevision, input.operation));
  server.handle(undoMusicEdit, (input) => service.undo(input, input.expectedRevision));
  server.handle(exportMusicMidi, (input) => service.exportMidi(input));
  server.handle(redoMusicEdit, (input) => service.redo(input, input.expectedRevision));
}
