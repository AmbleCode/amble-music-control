import { useCallback, useRef, useState } from "react";
import { Text, View, type GestureResponderEvent } from "react-native";
import type { Note, Track } from "../../shared/song";
import { newId } from "../../shared/operations";
import { useEditor } from "../editor";
import { METRICS, dragNotes, hitTest, noteRect, normalizeRect, notesInRect, pitchName, pitchToY, xToTick, yToPitch, type DragKind, type Rect } from "../geometry";
import { isTouch, localPoint, modifiers, useDomEvent } from "../platform";
import { withAlpha } from "../theme";
import { Playhead, touchStyle, usePinch } from "./timeline";

type Gesture =
  | { kind: "drag"; mode: DragKind; anchor: Note; notes: Note[]; x0: number; y0: number; moved: boolean; copy: boolean }
  | { kind: "create"; note: Note; x0: number; y0: number }
  | { kind: "box"; x0: number; y0: number; pageX: number; pageY: number; keep: string[] }
  | null;

/** Note rectangles plus the pencil and selection interaction. Children ignore pointers so the grid sees every event. */
export function NoteGrid({ track, ghosts, color, ppt, keyHeight, width, from, to }: {
  track: Track; ghosts: { notes: readonly Note[]; color: string }[]; color: string; ppt: number; keyHeight: number; width: number; from: number; to: number;
}) {
  const editor = useEditor();
  const { t, api, apply, tool, snap, step, selected, setSelected, setFocus, setEvents, draw, preferences } = editor;
  const gesture = useRef<Gesture>(null);
  const preview = useRef<(() => void) | null>(null);
  const [draft, setDraft] = useState<Note[]>([]);
  const [box, setBox] = useState<Rect | null>(null);
  const pinch = usePinch();
  const drums = track.isDrums;

  const sound = (pitch: number, velocity: number) => {
    preview.current?.();
    preview.current = api.playing ? null : api.player.preview(track, pitch, velocity);
  };
  const release = () => { preview.current?.(); preview.current = null; };

  const start = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y, pageX, pageY } = e.nativeEvent;
    setFocus("notes");
    setEvents(new Set());
    const hit = hitTest(track.notes, x, y, ppt, keyHeight);
    if (hit) {
      if (modifiers.shift) {
        const next = new Set(selected);
        if (!next.delete(hit.noteId)) next.add(hit.noteId);
        setSelected(next);
        return;
      }
      const note = track.notes.find((n) => n.id === hit.noteId)!;
      const ids = selected.has(hit.noteId) ? selected : new Set([hit.noteId]);
      setSelected(ids);
      sound(note.pitch, note.velocity);
      gesture.current = { kind: "drag", mode: hit.zone === "body" || drums ? "move" : hit.zone === "end" ? "resize-end" : "resize-start", anchor: note, notes: track.notes.filter((n) => ids.has(n.id)), x0: pageX, y0: pageY, moved: false, copy: modifiers.mod };
    } else if (tool === "pencil" && !modifiers.shift) {
      const note: Note = { id: newId(), tick: snap(xToTick(x, ppt), drums ? "round" : "floor", modifiers.shift), duration: drums ? 60 : (draw.current.length ?? step), pitch: yToPitch(y, keyHeight), velocity: draw.current.velocity };
      gesture.current = { kind: "create", note, x0: pageX, y0: pageY };
      setDraft([note]);
      setSelected(new Set([note.id]));
      sound(note.pitch, note.velocity);
    } else {
      const keep = modifiers.shift ? [...selected] : [];
      gesture.current = { kind: "box", x0: x, y0: y, pageX, pageY, keep };
      setSelected(new Set(keep));
    }
  };

  const move = (e: GestureResponderEvent) => {
    if (pinch.active(e)) { gesture.current = null; setDraft([]); setBox(null); release(); return; }
    const g = gesture.current;
    if (!g) return;
    const { pageX, pageY } = e.nativeEvent;
    if (g.kind === "box") {
      const r = normalizeRect(g.x0, g.y0, g.x0 + pageX - g.pageX, g.y0 + pageY - g.pageY);
      setBox(r);
      setSelected(new Set([...g.keep, ...notesInRect(track.notes, r, ppt, keyHeight)]));
      return;
    }
    const dx = pageX - g.x0, dy = pageY - g.y0;
    const dPitch = -Math.round(dy / keyHeight);
    const snapped = (tick: number) => snap(tick, "round", modifiers.shift);
    if (g.kind === "drag") {
      if (!g.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      g.moved = true;
      const next = dragNotes(g.notes, g.anchor, g.mode, xToTick(dx, ppt), g.mode === "move" ? dPitch : 0, snapped, modifiers.shift ? 10 : step);
      const anchor = next.find((n) => n.id === g.anchor.id)!;
      if (anchor.pitch !== draft.find((n) => n.id === g.anchor.id)?.pitch && g.mode === "move" && anchor.pitch !== g.anchor.pitch) sound(anchor.pitch, anchor.velocity);
      setDraft(next);
    } else {
      // Dragging while drawing moves the new note; on touch it sets the length as well.
      const moved = isTouch
        ? { ...g.note, pitch: Math.max(0, Math.min(127, g.note.pitch + dPitch)), duration: Math.max(step, snapped(g.note.tick + g.note.duration + xToTick(dx, ppt)) - g.note.tick) }
        : dragNotes([g.note], g.note, "move", xToTick(dx, ppt), dPitch, snapped, step)[0];
      if (moved.pitch !== draft[0]?.pitch) sound(moved.pitch, moved.velocity);
      setDraft([moved]);
    }
  };

  const end = () => {
    pinch.end();
    release();
    const g = gesture.current;
    gesture.current = null;
    if (g?.kind === "drag" && g.moved && draft.length) {
      if (g.copy && g.mode === "move") {
        const copies = draft.map((n) => ({ ...n, id: newId() }));
        apply({ type: "add_notes", trackId: track.id, notes: copies });
        setSelected(new Set(copies.map((n) => n.id)));
      } else {
        apply({ type: "update_notes", trackId: track.id, notes: draft.map(({ id, tick, duration, pitch }) => ({ id, tick, duration, pitch })) });
        if (g.mode !== "move") draw.current.length = draft.find((n) => n.id === g.anchor.id)?.duration ?? draw.current.length;
      }
    } else if (g?.kind === "create") {
      apply({ type: "add_notes", trackId: track.id, notes: [draft[0] ?? g.note] });
    }
    setDraft([]);
    setBox(null);
  };

  // Right press: the pencil removes the note under the pointer, the selection tool opens the edit menu.
  const context = useCallback((e: { preventDefault(): void }, element: unknown) => {
    e.preventDefault();
    const point = localPoint(e, element);
    const hit = hitTest(track.notes, point.x, point.y, ppt, keyHeight);
    if (tool === "pencil") { if (hit) apply({ type: "remove_notes", trackId: track.id, noteIds: [hit.noteId] }); return; }
    if (hit && !selected.has(hit.noteId)) setSelected(new Set([hit.noteId]));
    setFocus("notes");
    editor.setDialog({ kind: "edit" });
  }, [apply, editor, keyHeight, ppt, selected, setFocus, setSelected, tool, track]);
  const ref = useDomEvent("contextmenu", context);

  const drafted = new Map(draft.map((n) => [n.id, n]));
  const visible = (n: Note) => (n.tick + n.duration) * ppt >= from && n.tick * ppt <= to;
  const noteView = (n: Note) => {
    const r = noteRect(n, ppt, keyHeight);
    const isSelected = selected.has(n.id);
    const style = drums
      ? { left: r.x - keyHeight / 2 + 1, width: keyHeight - 2, borderRadius: keyHeight / 2 }
      : { left: r.x, width: r.width, borderRadius: 2 };
    return (
      <View key={n.id} pointerEvents="none" style={[{ position: "absolute", top: r.y + 1, height: r.height - 2, backgroundColor: isSelected ? t.fg : color, opacity: 0.4 + 0.6 * (n.velocity / 127), borderWidth: 1, borderColor: isSelected ? t.accent : withAlpha("#000000", 0.35), overflow: "hidden", justifyContent: "center" }, style]}>
        {preferences.noteLabels && !drums && r.width > 22 && keyHeight >= 12 ? <Text numberOfLines={1} style={{ fontSize: 9, paddingLeft: 2, color: isSelected ? t.bg : "#000000" }}>{pitchName(n.pitch)}</Text> : null}
      </View>
    );
  };

  return (
    <View ref={ref}
      accessibilityLabel="Note grid"
      onStartShouldSetResponder={(e) => tool !== "hand" || e.nativeEvent.touches.length > 1}
      onMoveShouldSetResponder={(e) => e.nativeEvent.touches.length > 1}
      onResponderTerminationRequest={() => false}
      onResponderGrant={start} onResponderMove={move} onResponderRelease={end} onResponderTerminate={end}
      style={[{ position: "absolute", left: 0, top: 0, width, height: (METRICS.maxPitch + 1) * keyHeight }, touchStyle(tool !== "hand")]}
    >
      {ghosts.flatMap((g, i) => g.notes.filter(visible).map((n) => {
        const r = noteRect(n, ppt, keyHeight);
        return <View key={`${i}${n.id}`} pointerEvents="none" style={{ position: "absolute", left: r.x, top: r.y + 3, width: r.width, height: r.height - 6, borderRadius: 2, backgroundColor: g.color, opacity: 0.22 }} />;
      }))}
      {track.notes.filter(visible).map((n) => noteView(drafted.get(n.id) ?? n))}
      {draft.filter((n) => !track.notes.some((x) => x.id === n.id)).map(noteView)}
      {box ? <View pointerEvents="none" style={{ position: "absolute", left: box.x, top: box.y, width: box.width, height: box.height, backgroundColor: t.selection, borderWidth: 1, borderColor: t.accent }} /> : null}
      {draft.length ? <Text pointerEvents="none" style={{ position: "absolute", left: draft[0].tick * ppt, top: Math.max(0, pitchToY(draft[0].pitch, keyHeight) - 14), fontSize: 10, color: t.fg }}>{pitchName(draft[0].pitch)}</Text> : null}
      <Playhead ppt={ppt} />
    </View>
  );
}
