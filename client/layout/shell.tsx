import { useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { GRIDS, METRICS, contentTicks } from "../geometry";
import type { MusicApi } from "../session";
import { editorTokens, useEditorTheme } from "../theme";
import { PianoRoll } from "./piano-roll";
import { Toolbar, type Tool } from "./toolbar";
import { TrackList } from "./track-list";

// The panel has no DOM typings; this is the slice of the browser keyboard event it reads.
interface KeyEvent { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; target: { tagName?: string } | null; preventDefault(): void }
interface KeyDocument { addEventListener(type: "keydown", fn: (e: KeyEvent) => void): void; removeEventListener(type: "keydown", fn: (e: KeyEvent) => void): void }

const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

export function EditorShell({ api }: { api: MusicApi }) {
  const theme = useEditorTheme();
  const t = useMemo(() => editorTokens(theme), [theme]);
  const { song } = api;
  const [trackId, setTrackId] = useState<string | null>(song.tracks[0]?.id ?? null);
  const [tool, setTool] = useState<Tool>("pencil");
  const [gridIndex, setGridIndex] = useState(3);
  const [zoomIndex, setZoomIndex] = useState(3);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [cursor, setCursor] = useState(0);
  const track = song.tracks.find((x) => x.id === trackId) ?? song.tracks[0] ?? null;
  const zoom = ZOOM_STEPS[zoomIndex];
  const ppt = METRICS.pixelsPerTick * zoom;
  const all = useMemo(() => song.tracks.flatMap((x) => x.notes), [song.tracks]);
  const width = Math.round(contentTicks(all, song.timeSignature.numerator, song.timeSignature.denominator) * ppt);

  useEffect(() => { if (track && track.id !== trackId) setTrackId(track.id); }, [track, trackId]);
  useEffect(() => { setSelected((s) => { const ids = new Set(track?.notes.map((n) => n.id)); const kept = [...s].filter((id) => ids.has(id)); return kept.length === s.size ? s : new Set(kept); }); }, [track]);

  useEffect(() => {
    const doc = (globalThis as { document?: KeyDocument }).document;
    if (!doc) return;
    const onKey = (e: KeyEvent) => {
      const el = e.target;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      const mod = e.ctrlKey || e.metaKey;
      if ((e.key === "Delete" || e.key === "Backspace") && track && selected.size) {
        e.preventDefault();
        api.apply({ type: "remove_notes", trackId: track.id, noteIds: [...selected] });
        setSelected(new Set());
      } else if (e.key === " ") { e.preventDefault(); if (api.playing) api.stop(); else api.play(cursor); }
      else if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) api.redo(); else api.undo(); }
      else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); api.redo(); }
      else if (mod && e.key.toLowerCase() === "a" && track) { e.preventDefault(); setSelected(new Set(track.notes.map((n) => n.id))); }
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, [api, cursor, selected, track]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Toolbar t={t} api={api} tool={tool} onTool={setTool} gridIndex={gridIndex} onGrid={setGridIndex} zoom={zoom} cursor={cursor}
        onZoom={(d) => setZoomIndex((i) => Math.max(0, Math.min(ZOOM_STEPS.length - 1, i + d)))} />
      <View style={{ flex: 1, flexDirection: "row", minHeight: 0 }}>
        <TrackList t={t} api={api} selectedId={track?.id ?? null} onSelect={setTrackId} />
        {track ? (
          <PianoRoll t={t} api={api} track={track} tool={tool} grid={GRIDS[gridIndex].ticks} ppt={ppt} keyHeight={METRICS.keyHeight} width={width}
            selected={selected} onSelect={(ids) => setSelected(new Set(ids))} cursor={cursor} onSeek={setCursor} />
        ) : (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><Text style={{ color: t.fg3, fontSize: 12 }}>Add a track</Text></View>
        )}
      </View>
    </View>
  );
}
