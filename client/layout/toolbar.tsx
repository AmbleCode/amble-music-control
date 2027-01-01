import { Text } from "react-native";
import { barAt, formatPosition } from "../../shared/timing";
import { useEditor, type ViewName } from "../editor";
import type { Files } from "../files";
import { gridTicks } from "../geometry";
import { Bar, Btn, Divider, Field } from "../ui";

export const VIEWS: [ViewName, string][] = [["roll", "piano-roll"], ["arrange", "arrange"], ["tempo", "tempo"], ["events", "event-list"], ["falling", "vertical-view"]];

/** File menu, title, views, undo and settings; below it the transport and tools. */
export function Toolbar({ files }: { files: Files }) {
  const editor = useEditor();
  const { t, tr, api, song, apply, view, setView, setDialog, narrow, cursor, web } = editor;
  const at = api.playTick ?? cursor;
  const tempo = song.tempos.filter((x) => x.tick <= at).at(-1) ?? song.tempos[0];
  const signature = barAt(song.timeSignatures, at).signature;
  const { tool, setTool, grid, setGrid, setZoomX, metronome, setMetronome, loop, setLoop, preferences, setPreferences, scale } = editor;
  const gridLabel = `1/${grid.division}${grid.triplet ? "T" : grid.dotted ? "." : ""}`;
  const status = editor.notice ?? api.error;

  return (
    <>
      <Bar t={t}>
        {narrow ? <Btn t={t} label="☰" title={tr("track")} onPress={() => setDialog({ kind: "tracks" })} /> : null}
        <Btn t={t} label={tr("file")} onPress={() => setDialog({ kind: "file" })} />
        <Btn t={t} label={tr("edit")} onPress={() => setDialog({ kind: "edit" })} />
        <Field t={t} value={song.title} width={narrow ? 110 : 160} label="Song title" onCommit={(title) => title.trim() && apply({ type: "set_title", title: title.trim().slice(0, 120) })} />
        <Divider t={t} />
        {VIEWS.map(([name, key]) => <Btn key={name} t={t} label={tr(key)} active={view === name} onPress={() => { setView(name); editor.setFocus(name === "roll" ? "notes" : name === "falling" ? "notes" : name); }} />)}
        <Divider t={t} />
        {status ? <Text numberOfLines={1} onPress={() => editor.setNotice(null)} style={{ fontSize: 11, color: t.danger }}>{status}</Text> : files.exporting ? <Text style={{ fontSize: 11, color: t.fg3 }}>{tr("exporting-audio")}</Text> : api.busy ? <Text style={{ fontSize: 11, color: t.fg3 }}>Saving</Text> : null}
        <Text style={{ flex: 1 }} />
        <Btn t={t} label="↶" title="Undo" disabled={!api.canUndo} onPress={api.undo} />
        <Btn t={t} label="↷" title="Redo" disabled={!api.canRedo} onPress={api.redo} />
        <Btn t={t} label="⚙" title={tr("settings")} onPress={() => setDialog({ kind: "settings" })} />
        <Btn t={t} label="?" title={tr("help")} onPress={() => setDialog({ kind: "help" })} />
      </Bar>
      <Bar t={t}>
        <Btn t={t} label="⏮" title={tr("rewind")} onPress={() => editor.skip(-1)} />
        <Btn t={t} label={api.playing ? "⏸" : "▶"} title={tr("play-pause")} active={api.playing} onPress={editor.playPause} />
        <Btn t={t} label="■" title={tr("stop")} onPress={editor.stopPlayback} />
        <Btn t={t} label="⏭" title={tr("fast-forward")} onPress={() => editor.skip(1)} />
        {web ? <Btn t={t} label="●" title={tr("record")} active={editor.isRecording} disabled={!preferences.inputs.length && !editor.isRecording} onPress={editor.record} /> : null}
        <Btn t={t} label="⟲" title="Loop" active={loop} disabled={!song.loop} onPress={() => setLoop(!loop)} />
        <Btn t={t} label="♩" title={tr("metronome", "Metronome")} active={metronome} onPress={() => setMetronome(!metronome)} />
        <Text accessibilityLabel="Position" style={{ fontSize: 12, fontVariant: ["tabular-nums"], color: t.fg2, minWidth: 66, textAlign: "center" }}>{formatPosition(song.timeSignatures, at)}</Text>
        <Text style={{ fontSize: 11, color: t.fg3 }}>BPM</Text>
        <Field t={t} value={String(Math.round(tempo.bpm * 100) / 100)} width={52} align="center" label="BPM" onCommit={(text) => { const bpm = Number(text); if (bpm >= 20 && bpm <= 400) apply({ type: "set_tempo", bpm, tick: tempo.tick }); }} />
        <Btn t={t} label={`${signature.numerator}/${signature.denominator}`} title={tr("time-signature")} onPress={() => setDialog({ kind: "timeSignature", tick: at })} />
        <Divider t={t} />
        <Btn t={t} label="✎" title={tr("pencil-tool")} active={tool === "pencil"} onPress={() => setTool("pencil")} />
        <Btn t={t} label="⬚" title={tr("selection-tool")} active={tool === "select"} onPress={() => setTool("select")} />
        <Btn t={t} label="✋" title="Hand tool (scroll)" active={tool === "hand"} onPress={() => setTool("hand")} />
        <Btn t={t} label={gridLabel} title={`${tr("quantize")} ${gridTicks(grid)}`} onPress={() => setDialog({ kind: "grid" })} />
        <Btn t={t} label="⌗" title={tr("snap-to-grid")} active={grid.snap} onPress={() => setGrid({ ...grid, snap: !grid.snap })} />
        <Btn t={t} label="⇥" title={tr("auto-scroll")} active={preferences.autoScroll} onPress={() => setPreferences({ autoScroll: !preferences.autoScroll })} />
        {view === "roll" ? <Btn t={t} label={tr("scale", "Scale")} active={!!scale} onPress={() => setDialog({ kind: "scale" })} /> : null}
        <Divider t={t} />
        <Btn t={t} label="−" title="Zoom out" onPress={() => setZoomX((z) => Math.max(0.15, z / 1.3))} />
        <Btn t={t} label="1:1" title={tr("reset")} onPress={() => { setZoomX(1); editor.setZoomY(1); }} />
        <Btn t={t} label="+" title="Zoom in" onPress={() => setZoomX((z) => Math.min(8, z * 1.3))} />
        {view === "roll" || view === "falling" ? (
          <>
            <Btn t={t} label="↕−" title="Shorter keys" onPress={() => editor.setZoomY((z) => Math.max(0.5, z / 1.2))} />
            <Btn t={t} label="↕+" title="Taller keys" onPress={() => editor.setZoomY((z) => Math.min(3, z * 1.2))} />
          </>
        ) : null}
      </Bar>
    </>
  );
}
