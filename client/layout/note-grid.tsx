import { useRef, useState } from "react";
import { View, type GestureResponderEvent } from "react-native";
import type { Note, Operation, Track } from "../../shared/song";
import { METRICS, dragNote, hitTest, noteRect, normalizeRect, notesInRect, snapTick, xToTick, yToPitch, type DragKind, type Rect } from "../geometry";
import type { EditorTokens } from "../theme";
import { withAlpha } from "../theme";
import type { Tool } from "./toolbar";

type Gesture =
  | { kind: "drag"; mode: DragKind; ids: string[]; x0: number; y0: number; moved: boolean }
  | { kind: "create"; tick: number; pitch: number; x0: number }
  | { kind: "box"; x0: number; y0: number }
  | null;

interface Props {
  t: EditorTokens; track: Track; ghosts: { notes: readonly Note[]; color: string }[]; color: string; tool: Tool;
  ppt: number; keyHeight: number; grid: number; width: number; selected: ReadonlySet<string>; cursor: number; playTick: number | null;
  onSelect(ids: string[]): void; onOperation(op: Operation): void;
}

/** Note rectangles plus the pencil and select interaction. Children ignore pointers so the grid sees every event. */
export function NoteGrid(p: Props) {
  const { t, track, ppt, keyHeight, grid } = p;
  const gesture = useRef<Gesture>(null);
  const [draft, setDraft] = useState<Map<string, Note>>(new Map());
  const [creating, setCreating] = useState<Note | null>(null);
  const [box, setBox] = useState<Rect | null>(null);

  const start = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y, pageX, pageY } = e.nativeEvent;
    const hit = hitTest(track.notes, x, y, ppt, keyHeight);
    if (hit) {
      const ids = p.selected.has(hit.noteId) ? [...p.selected] : [hit.noteId];
      if (!p.selected.has(hit.noteId)) p.onSelect(ids);
      gesture.current = { kind: "drag", mode: hit.zone === "body" ? "move" : hit.zone === "end" ? "resize-end" : "resize-start", ids, x0: pageX, y0: pageY, moved: false };
    } else if (p.tool === "pencil") {
      const tick = snapTick(xToTick(x, ppt), grid);
      const pitch = yToPitch(y, keyHeight);
      gesture.current = { kind: "create", tick, pitch, x0: pageX };
      setCreating({ id: "new", tick, duration: grid, pitch, velocity: 100 });
      p.onSelect([]);
    } else {
      gesture.current = { kind: "box", x0: x, y0: y };
      p.onSelect([]);
    }
  };

  const move = (e: GestureResponderEvent) => {
    const g = gesture.current;
    if (!g) return;
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    if (g.kind === "drag") {
      const dx = pageX - g.x0, dy = pageY - g.y0;
      if (!g.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      g.moved = true;
      const dPitch = -Math.round(dy / keyHeight);
      const next = new Map<string, Note>();
      for (const n of track.notes) if (g.ids.includes(n.id)) next.set(n.id, dragNote(n, g.mode, xToTick(dx, ppt), g.mode === "move" ? dPitch : 0, grid));
      setDraft(next);
    } else if (g.kind === "create") {
      const end = Math.max(g.tick + grid, snapTick(g.tick + xToTick(pageX - g.x0, ppt) + grid, grid));
      setCreating({ id: "new", tick: g.tick, duration: end - g.tick, pitch: g.pitch, velocity: 100 });
    } else {
      const r = normalizeRect(g.x0, g.y0, locationX, locationY);
      setBox(r);
      p.onSelect(notesInRect(track.notes, r, ppt, keyHeight));
    }
  };

  const end = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.kind === "drag" && g.moved) {
      const patches = [...draft.values()].map((n) => ({ id: n.id, tick: n.tick, duration: n.duration, pitch: n.pitch }));
      if (patches.length) p.onOperation({ type: "update_notes", trackId: track.id, notes: patches });
    } else if (g?.kind === "create" && creating) {
      p.onOperation({ type: "add_notes", trackId: track.id, notes: [{ tick: creating.tick, duration: creating.duration, pitch: creating.pitch, velocity: creating.velocity }] });
    }
    setDraft(new Map());
    setCreating(null);
    setBox(null);
  };

  const noteView = (n: Note, key: string, selected: boolean) => {
    const r = noteRect(n, ppt, keyHeight);
    return <View key={key} pointerEvents="none" style={{ position: "absolute", left: r.x, top: r.y + 1, width: r.width, height: r.height - 2, borderRadius: 2, backgroundColor: p.color, opacity: 0.45 + 0.55 * (n.velocity / 127), borderWidth: selected ? 2 : 1, borderColor: selected ? t.fg : withAlpha("#000000", 0.35) }} />;
  };

  return (
    <View onStartShouldSetResponder={() => true} onResponderGrant={start} onResponderMove={move} onResponderRelease={end} onResponderTerminate={end} style={{ position: "absolute", left: 0, top: 0, width: p.width, height: (METRICS.maxPitch + 1) * keyHeight }}>
      {p.ghosts.flatMap((g, i) => g.notes.map((n) => {
        const r = noteRect(n, ppt, keyHeight);
        return <View key={`${i}${n.id}`} pointerEvents="none" style={{ position: "absolute", left: r.x, top: r.y + 3, width: r.width, height: r.height - 6, borderRadius: 2, backgroundColor: g.color, opacity: 0.22 }} />;
      }))}
      {track.notes.map((n) => noteView(draft.get(n.id) ?? n, n.id, p.selected.has(n.id)))}
      {creating ? noteView(creating, "new", false) : null}
      {box ? <View pointerEvents="none" style={{ position: "absolute", left: box.x, top: box.y, width: box.width, height: box.height, backgroundColor: t.selection, borderWidth: 1, borderColor: t.accent }} /> : null}
      <View pointerEvents="none" style={{ position: "absolute", left: (p.playTick ?? p.cursor) * ppt, top: 0, bottom: 0, width: 2, backgroundColor: t.accent, opacity: 0.8 }} />
    </View>
  );
}
