/** Every track on one timeline: select a range of time and tracks, then move or change it. */
import { useCallback, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, type GestureResponderEvent } from "react-native";
import { MAX_TRACKS } from "../../shared/song";
import { barAt } from "../../shared/timing";
import { useEditor, type Range } from "../editor";
import { METRICS, contentTicks, xToTick } from "../geometry";
import { modifiers, mergeRefs, useDomEvent } from "../platform";
import { trackColor } from "../theme";
import { Bar, Btn, Divider } from "../ui";
import { GridLines } from "./roll-parts";
import { Follower, Playhead, Ruler, touchStyle, usePinch, useViewport, useWheelZoom } from "./timeline";

const ROW = 44;

export function Arrange() {
  const editor = useEditor();
  const { t, tr, song, narrow, zoomX, range, setRange, setFocus, apply, seek, cursor, api, track, selectTrack, setView, setDialog, tool, step, canPaste } = editor;
  const rulerRef = useRef<ScrollView>(null);
  const ppt = METRICS.pixelsPerTick * zoomX * 0.5;
  const view = useViewport(ppt, [rulerRef]);
  const wheel = useWheelZoom(false);
  const pinch = usePinch();
  const width = Math.round(contentTicks(song, Math.max(cursor, api.playTick ?? 0)) * ppt);
  const nameWidth = narrow ? 92 : 150;
  const lastTap = useRef({ id: "", at: 0 });
  const [drag, setDrag] = useState<{ range: Range; shift: number; rows: number } | null>(null);
  const gesture = useRef<{ kind: "select" | "move"; x0: number; y0: number; pageX: number; pageY: number; moved: boolean } | null>(null);

  // Ranges snap to whole bars unless the grid is finer and Shift is held.
  const floorBar = (tick: number) => barAt(song.timeSignatures, Math.max(0, tick)).start;
  const rowAt = (y: number) => Math.max(0, Math.min(song.tracks.length - 1, Math.floor(y / ROW)));
  const rangeFor = (x0: number, y0: number, x1: number, y1: number): Range => {
    const a = xToTick(Math.max(0, Math.min(x0, x1)), ppt), b = xToTick(Math.max(0, Math.max(x0, x1)), ppt);
    const start = modifiers.shift ? editor.snap(a, "floor") : floorBar(a);
    const end = modifiers.shift ? Math.max(start + step, editor.snap(b)) : barAt(song.timeSignatures, b).end;
    return { start, end, top: Math.min(rowAt(y0), rowAt(y1)), bottom: Math.max(rowAt(y0), rowAt(y1)) };
  };

  const start = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y, pageX, pageY } = e.nativeEvent;
    setFocus("arrange");
    const inside = range && x >= range.start * ppt && x < range.end * ppt && rowAt(y) >= range.top && rowAt(y) <= range.bottom;
    gesture.current = { kind: inside ? "move" : "select", x0: x, y0: y, pageX, pageY, moved: false };
  };
  const move = (e: GestureResponderEvent) => {
    if (pinch.active(e)) { gesture.current = null; setDrag(null); return; }
    const g = gesture.current;
    if (!g) return;
    const dx = e.nativeEvent.pageX - g.pageX, dy = e.nativeEvent.pageY - g.pageY;
    if (!g.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    g.moved = true;
    if (g.kind === "select") setRange(rangeFor(g.x0, g.y0, g.x0 + dx, g.y0 + dy));
    else if (range) {
      const target = range.start + xToTick(dx, ppt);
      const snapped = modifiers.shift ? editor.snap(target) : floorBar(target + 960);
      const rows = Math.max(-range.top, Math.min(song.tracks.length - 1 - range.bottom, Math.round(dy / ROW)));
      setDrag({ range, shift: snapped - range.start, rows });
    }
  };
  const end = () => {
    pinch.end();
    const g = gesture.current;
    gesture.current = null;
    if (g && !g.moved) { setRange(null); seek(editor.snap(xToTick(g.x0, ppt))); }
    else if (drag && (drag.shift || drag.rows)) {
      const { range: r, shift, rows } = drag;
      apply({ type: "copy_range", trackIds: song.tracks.slice(r.top, r.bottom + 1).map((x) => x.id), start: r.start, end: r.end, toTick: r.start + shift, trackOffset: rows, move: true });
      setRange({ start: r.start + shift, end: r.end + shift, top: r.top + rows, bottom: r.bottom + rows });
    }
    setDrag(null);
  };

  const context = useCallback((e: { preventDefault(): void }) => { e.preventDefault(); setFocus("arrange"); setDialog({ kind: "edit" }); }, [setDialog, setFocus]);
  const ref = useDomEvent("contextmenu", context);
  const shown = drag ? { start: drag.range.start + drag.shift, end: drag.range.end + drag.shift, top: drag.range.top + drag.rows, bottom: drag.range.bottom + drag.rows } : range;

  return (
    <View ref={mergeRefs(wheel)} style={{ flex: 1, backgroundColor: t.rollBg }}>
      <Bar t={t}>
        <Btn t={t} label={tr("cut")} disabled={!range} onPress={() => { setFocus("arrange"); editor.cut(); }} />
        <Btn t={t} label={tr("copy")} disabled={!range} onPress={() => { setFocus("arrange"); editor.copy(); }} />
        <Btn t={t} label={tr("paste")} disabled={!canPaste()} onPress={() => { setFocus("arrange"); editor.paste(); }} />
        <Btn t={t} label={tr("duplicate")} disabled={!range} onPress={() => { setFocus("arrange"); editor.duplicate(); }} />
        <Btn t={t} label={tr("delete")} disabled={!range} onPress={() => { setFocus("arrange"); editor.remove(); }} />
        <Btn t={t} label="More" disabled={!range} onPress={() => { setFocus("arrange"); setDialog({ kind: "edit" }); }} />
        <Divider t={t} />
        <Btn t={t} label={tr("add-track")} disabled={song.tracks.length >= MAX_TRACKS} onPress={() => apply({ type: "add_track" })} />
        <Btn t={t} label={tr("duplicate-track")} disabled={!track || song.tracks.length >= MAX_TRACKS} onPress={() => track && apply({ type: "duplicate_track", trackId: track.id })} />
        <Btn t={t} label={tr("delete-track")} disabled={!track || song.tracks.length < 2} onPress={() => track && apply({ type: "remove_track", trackId: track.id })} />
      </Bar>
      <View style={{ flexDirection: "row", height: METRICS.rulerHeight }}>
        <View style={{ width: nameWidth, backgroundColor: t.bg1 }} />
        <Follower innerRef={rulerRef}><Ruler width={width} ppt={ppt} from={view.from} to={view.to} /></Follower>
      </View>
      <ScrollView style={{ flex: 1 }}>
        <View style={{ flexDirection: "row" }}>
          <View style={{ width: nameWidth, backgroundColor: t.bg1 }}>
            {song.tracks.map((x, i) => (
              <Pressable key={x.id} accessibilityLabel={`Open ${x.name}`}
                onPress={() => {
                  // A second press opens the track in the piano roll.
                  const again = lastTap.current.id === x.id && Date.now() - lastTap.current.at < 400;
                  lastTap.current = { id: x.id, at: Date.now() };
                  selectTrack(x.id);
                  if (again) setView("roll");
                }}
                style={{ height: ROW, justifyContent: "center", paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: t.border, borderLeftWidth: 3, borderLeftColor: trackColor(i, x.color), backgroundColor: x.id === track?.id ? t.accentSoft : "transparent" }}>
                <Text numberOfLines={1} style={{ fontSize: 12, color: t.fg }}>{x.name}</Text>
              </Pressable>
            ))}
          </View>
          <ScrollView ref={view.ref} horizontal scrollEventThrottle={16} onScroll={view.onScroll} onLayout={(e) => view.onWidth(e.nativeEvent.layout.width)} style={{ flex: 1 }}>
            <View ref={ref} accessibilityLabel="Arrangement"
              onStartShouldSetResponder={(e) => tool !== "hand" || e.nativeEvent.touches.length > 1}
              onResponderTerminationRequest={() => false}
              onResponderGrant={start} onResponderMove={move} onResponderRelease={end} onResponderTerminate={end}
              style={[{ width, height: song.tracks.length * ROW }, touchStyle(tool !== "hand")]}>
              <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, bottom: 0 }}>
                <GridLines t={t} song={song} ppt={ppt} step={1920} bars from={view.from} to={Math.min(width, view.to)} />
              </View>
              {song.tracks.map((x, i) => (
                <View key={x.id} pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: i * ROW, height: ROW, borderBottomWidth: 1, borderBottomColor: t.border }}>
                  {x.notes.filter((n) => (n.tick + n.duration) * ppt >= view.from && n.tick * ppt <= view.to).map((n) => (
                    <View key={n.id} style={{ position: "absolute", left: n.tick * ppt, width: Math.max(2, n.duration * ppt - 1), top: 2 + ((127 - n.pitch) / 127) * (ROW - 6), height: 2, backgroundColor: trackColor(i, x.color) }} />
                  ))}
                </View>
              ))}
              {shown ? <View pointerEvents="none" style={{ position: "absolute", left: shown.start * ppt, width: (shown.end - shown.start) * ppt, top: shown.top * ROW, height: (shown.bottom - shown.top + 1) * ROW, backgroundColor: t.selection, borderWidth: 1, borderColor: t.accent }} /> : null}
              <Playhead ppt={ppt} />
            </View>
          </ScrollView>
        </View>
      </ScrollView>
    </View>
  );
}
