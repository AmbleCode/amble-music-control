import { useCallback, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { EditorContext, useEditorState, type Editor } from "../editor";
import { useFiles } from "../files";
import { mergeRefs, useDomEvent } from "../platform";
import type { MusicApi } from "../session";
import { LAYOUT, editorTokens, useEditorTheme } from "../theme";
import { Arrange } from "./arrange";
import { Dialogs } from "./dialogs";
import { EventList } from "./event-list";
import { FallingNotes } from "./falling";
import { PianoRoll } from "./piano-roll";
import { useShortcuts } from "./shortcuts";
import { TempoView } from "./tempo";
import { Toolbar } from "./toolbar";
import { TrackList } from "./track-list";

export function EditorShell({ api, visible }: { api: MusicApi; visible: boolean }) {
  const theme = useEditorTheme();
  const t = useMemo(() => editorTokens(theme), [theme]);
  const [width, setWidth] = useState(1000);
  const state = useEditorState(api);
  const editor: Editor = { ...state, t, narrow: width < LAYOUT.narrow };
  return (
    <EditorContext.Provider value={editor}>
      <Body editor={editor} visible={visible} onWidth={setWidth} />
    </EditorContext.Provider>
  );
}

function Body({ editor, visible, onWidth }: { editor: Editor; visible: boolean; onWidth(width: number): void }) {
  const { t, view, track, narrow, dialog, setDialog } = editor;
  const files = useFiles(editor);
  const root = useShortcuts(editor, files, visible);
  // A MIDI file dropped on the panel opens it.
  const over = useCallback((e: { preventDefault(): void }) => e.preventDefault(), []);
  const drop = useCallback((e: { preventDefault(): void; dataTransfer: { files: ArrayLike<{ name: string; arrayBuffer(): Promise<ArrayBuffer> }> } }) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file && /\.(mid|midi)$/i.test(file.name)) void file.arrayBuffer().then((data) => files.load(file.name, data, null));
  }, [files]);
  const overRef = useDomEvent("dragover", over);
  const dropRef = useDomEvent("drop", drop);
  return (
    <View ref={mergeRefs(root, overRef, dropRef)} onLayout={(e) => onWidth(e.nativeEvent.layout.width)} style={{ flex: 1, backgroundColor: t.bg }}>
      <Toolbar files={files} />
      <View style={{ flex: 1, flexDirection: "row", minHeight: 0 }}>
        {!narrow && (view === "roll" || view === "events") ? <TrackList /> : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          {view === "roll" ? <PianoRoll /> : view === "arrange" ? <Arrange /> : view === "tempo" ? <TempoView /> : view === "falling" ? <FallingNotes /> : track ? <EventList track={track} /> : null}
        </View>
        {narrow && dialog?.kind === "tracks" ? (
          <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, flexDirection: "row", zIndex: 10 }}>
            <TrackList onPicked={() => setDialog(null)} />
            <Pressable accessibilityLabel="Close" onPress={() => setDialog(null)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)" }} />
          </View>
        ) : null}
      </View>
      <Dialogs files={files} />
    </View>
  );
}
