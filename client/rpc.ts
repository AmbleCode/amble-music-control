import { useRpc } from "@amble/plugin/client";
import { applyMusicEdit, getMusicEditor, redoMusicEdit, undoMusicEdit } from "../shared/actions";

export function useMusicEditorRpc() {
  return {
    get: useRpc(getMusicEditor),
    apply: useRpc(applyMusicEdit),
    undo: useRpc(undoMusicEdit),
    redo: useRpc(redoMusicEdit),
  };
}
export type MusicEditorRpc = ReturnType<typeof useMusicEditorRpc>;
