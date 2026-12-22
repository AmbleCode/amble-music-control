import { Text, View } from "react-native";
import { GRIDS } from "../geometry";
import type { MusicApi } from "../session";
import { LAYOUT, type EditorTokens } from "../theme";
import { Btn, Field } from "../ui";

export type Tool = "pencil" | "select";
const DENOMS = [1, 2, 4, 8, 16, 32] as const;

export function Toolbar({ t, api, tool, onTool, gridIndex, onGrid, zoom, onZoom, cursor }: {
  t: EditorTokens; api: MusicApi; tool: Tool; onTool(tool: Tool): void; gridIndex: number; onGrid(index: number): void;
  zoom: number; onZoom(delta: number): void; cursor: number;
}) {
  const { song } = api;
  const ts = song.timeSignature;
  const sep = <View style={{ width: 1, height: 20, backgroundColor: t.border }} />;
  return (
    <View style={{ minHeight: LAYOUT.toolbarHeight, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: t.bg1, borderBottomWidth: 1, borderBottomColor: t.border }}>
      <Field t={t} value={song.title} width={150} onCommit={(title) => title.trim() && api.apply({ type: "set_title", title: title.trim().slice(0, 120) })} />
      {sep}
      <Btn t={t} label={api.playing ? "Stop" : "Play"} width={52} active={api.playing} title="Play or stop (Space)" onPress={() => (api.playing ? api.stop() : api.play(cursor))} />
      {sep}
      <Text style={{ fontSize: 11, color: t.fg3 }}>BPM</Text>
      <Field t={t} value={String(Math.round(song.tempos[0].bpm))} width={46} align="center" onCommit={(text) => { const bpm = Number(text); if (bpm >= 20 && bpm <= 400) api.apply({ type: "set_tempo", bpm }); }} />
      <Field t={t} value={String(ts.numerator)} width={34} align="center" onCommit={(text) => { const n = Math.round(Number(text)); if (n >= 1 && n <= 32) api.apply({ type: "set_time_signature", numerator: n, denominator: ts.denominator }); }} />
      <Btn t={t} label={`/ ${ts.denominator}`} width={40} title="Beat unit" onPress={() => api.apply({ type: "set_time_signature", numerator: ts.numerator, denominator: DENOMS[(DENOMS.indexOf(ts.denominator) + 1) % DENOMS.length] })} />
      {sep}
      <Btn t={t} label="Pencil" width={52} active={tool === "pencil"} title="Draw notes" onPress={() => onTool("pencil")} />
      <Btn t={t} label="Select" width={52} active={tool === "select"} title="Select notes" onPress={() => onTool("select")} />
      <Btn t={t} label={`Snap ${GRIDS[gridIndex].label}`} width={72} title="Snap grid" onPress={() => onGrid((gridIndex + 1) % GRIDS.length)} />
      <Btn t={t} label="-" title="Zoom out" disabled={zoom <= 0.25} onPress={() => onZoom(-1)} />
      <Btn t={t} label="+" title="Zoom in" disabled={zoom >= 4} onPress={() => onZoom(1)} />
      <View style={{ flex: 1 }} />
      {api.error ? <Text numberOfLines={1} style={{ fontSize: 11, color: t.danger }}>{api.error}</Text> : api.busy ? <Text style={{ fontSize: 11, color: t.fg3 }}>Saving</Text> : null}
      <Btn t={t} label="Undo" width={46} disabled={!api.canUndo} title="Undo (Ctrl+Z)" onPress={api.undo} />
      <Btn t={t} label="Redo" width={46} disabled={!api.canRedo} title="Redo (Ctrl+Shift+Z)" onPress={api.redo} />
    </View>
  );
}
