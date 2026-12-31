/** Signal's keyboard shortcuts. They apply only while the panel was the last thing clicked. */
import { useEffect, useRef } from "react";
import type { Editor } from "../editor";
import type { Files } from "../files";
import { isWeb } from "../platform";

interface Key { key: string; code: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; target: { tagName?: string; isContentEditable?: boolean } | null; preventDefault(): void; stopPropagation(): void }

const SCROLL_STEP = 100;

interface Box { scrollWidth: number; scrollHeight: number; clientWidth: number; clientHeight: number; scrollBy(x: number, y: number): void }

/** Scrolls the biggest area of the panel that can move that way: the grid of the open view. */
function scrollBiggest(boxes: ArrayLike<Box>, dx: number, dy: number) {
  const movable = Array.from(boxes).filter((b) => (dx ? b.scrollWidth > b.clientWidth : b.scrollHeight > b.clientHeight) && b.clientWidth > 0 && b.clientHeight > 0);
  movable.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]?.scrollBy(dx, dy);
}

/** Returns false when the key is not one of ours. */
export function handleShortcut(e: Pick<Key, "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">, editor: Editor, files: Files, scroll: (dx: number, dy: number) => void = () => undefined): boolean {
  const mod = e.ctrlKey || e.metaKey;
  const track = editor.track;
  const move = (direction: 1 | -1) => {
    const next = editor.song.tracks[editor.trackIndex + direction];
    if (next) editor.selectTrack(next.id);
  };
  if (mod || e.altKey) {
    switch (e.code) {
      case "KeyS": void (e.shiftKey ? files.saveAs() : files.save()); return true;
      case "KeyO": void files.open(); return true;
      case "KeyN": files.newSong(); return true;
    }
    if (!mod) return false;
    switch (e.code) {
      case "KeyZ": if (e.shiftKey) editor.api.redo(); else editor.api.undo(); return true;
      case "KeyY": editor.api.redo(); return true;
      case "KeyA": editor.selectAll(); return true;
      case "KeyC": editor.copy(); return true;
      case "KeyX": editor.cut(); return true;
      case "KeyV": editor.paste(); return true;
      case "KeyD": editor.duplicate(); return true;
      case "Digit1": editor.setView("roll"); editor.setFocus("notes"); return true;
      case "Digit2": editor.setView("arrange"); editor.setFocus("arrange"); return true;
      case "Digit3": editor.setView("tempo"); editor.setFocus("tempo"); return true;
      case "ArrowLeft": scroll(-SCROLL_STEP, 0); return true;
      case "ArrowRight": scroll(SCROLL_STEP, 0); return true;
      case "ArrowUp": scroll(0, -SCROLL_STEP); return true;
      case "ArrowDown": scroll(0, SCROLL_STEP); return true;
    }
    return false;
  }
  switch (e.code) {
    case "Space": editor.playPause(); return true;
    case "Enter": editor.stopPlayback(); return true;
    case "KeyA": editor.skip(-1); return true;
    case "KeyD": editor.skip(1); return true;
    case "KeyR": if (editor.preferences.inputs.length || editor.isRecording) editor.record(); return true;
    case "KeyS": move(1); return true;
    case "KeyW": move(-1); return true;
    case "KeyN": if (track) editor.apply({ type: "set_track", trackId: track.id, solo: !track.solo }); return true;
    case "KeyM": if (track && !editor.song.tracks.some((t) => t.solo)) editor.apply({ type: "set_track", trackId: track.id, mute: !track.mute }); return true;
    case "Comma": if (track) editor.toggleGhost(track.id, false); return true;
    case "Digit1": editor.setTool("pencil"); return true;
    case "Digit2": editor.setTool("select"); return true;
    case "KeyT": if (editor.canEditNotes) editor.setDialog({ kind: "transpose" }); return true;
    case "KeyQ": editor.quantize(); return true;
    case "Slash": if (!e.shiftKey) return false; editor.setDialog({ kind: "help" }); return true;
    case "Delete":
    case "Backspace": editor.remove(); return true;
    case "Escape": editor.clearSelection(); editor.setDialog(null); return true;
    case "ArrowUp": if (!editor.selected.size) return false; editor.transpose(e.shiftKey ? 12 : 1); return true;
    case "ArrowDown": if (!editor.selected.size) return false; editor.transpose(e.shiftKey ? -12 : -1); return true;
    case "ArrowLeft": editor.selectNeighbour(-1); return true;
    case "ArrowRight": editor.selectNeighbour(1); return true;
  }
  return false;
}

export function useShortcuts(editor: Editor, files: Files, visible: boolean) {
  const latest = useRef({ editor, files });
  latest.current = { editor, files };
  const root = useRef<{ contains(node: unknown): boolean; querySelectorAll(selector: string): ArrayLike<Box> } | null>(null);
  const active = useRef(true);
  useEffect(() => {
    if (!isWeb || !visible) return;
    const doc = (globalThis as unknown as { document: { addEventListener(type: string, fn: (e: never) => void, capture?: boolean): void; removeEventListener(type: string, fn: (e: never) => void, capture?: boolean): void } }).document;
    const onPointer = (e: { target: unknown }) => { active.current = !!root.current?.contains(e.target); };
    const onKey = (e: Key) => {
      const el = e.target;
      if (!active.current || el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.isContentEditable) return;
      const { editor, files } = latest.current;
      // An open dialog keeps every key but Escape.
      if (editor.dialog && e.code !== "Escape") return;
      const scroll = (dx: number, dy: number) => { if (root.current) scrollBiggest(root.current.querySelectorAll("div"), dx, dy); };
      if (handleShortcut(e, editor, files, scroll)) { e.preventDefault(); e.stopPropagation(); }
    };
    doc.addEventListener("pointerdown", onPointer as never, true);
    doc.addEventListener("keydown", onKey as never);
    return () => { doc.removeEventListener("pointerdown", onPointer as never, true); doc.removeEventListener("keydown", onKey as never); };
  }, [visible]);
  return (node: unknown) => { root.current = node as typeof root.current; };
}
