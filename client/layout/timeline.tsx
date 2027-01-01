/** What every time-based view shares: the ruler, its flags, the playhead and horizontal scrolling. */
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ScrollView, Text, View, type GestureResponderEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { barsUntil } from "../../shared/timing";
import { useEditor } from "../editor";
import { METRICS, tickToX, xToTick } from "../geometry";
import { isWeb, localPoint, modifiers, useDomEvent } from "../platform";
import { withAlpha } from "../theme";

const CHUNK = 256;
export interface Viewport {
  ref: RefObject<ScrollView | null>;
  width: number;
  /** Visible range in pixels, widened and quantised so scrolling rarely re-renders. */
  from: number; to: number;
  onScroll(e: NativeSyntheticEvent<NativeScrollEvent>): void;
  onWidth(width: number): void;
}

/** Horizontal scroll state of a view, following the playhead while auto scroll is on. */
export function useViewport(ppt: number, followers: RefObject<ScrollView | null>[] = []): Viewport {
  const { api, cursor, preferences } = useEditor();
  const ref = useRef<ScrollView>(null);
  const offset = useRef(0);
  const [chunk, setChunk] = useState(0);
  const [width, setWidth] = useState(800);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    offset.current = x;
    for (const f of followers) f.current?.scrollTo({ x, animated: false });
    setChunk(Math.floor(x / CHUNK));
  };
  const reveal = useCallback((tick: number) => {
    const x = tick * ppt;
    if (x < offset.current || x > offset.current + width * 0.9) ref.current?.scrollTo({ x: Math.max(0, x - width * 0.1), animated: false });
  }, [ppt, width]);
  useEffect(() => { if (api.playTick !== null && preferences.autoScroll) reveal(api.playTick); }, [api.playTick, preferences.autoScroll, reveal]);
  // Jumps while stopped (skip, stop, ruler) keep the playhead on screen.
  useEffect(() => { reveal(cursor); }, [cursor]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ref, width, from: (chunk - 1) * CHUNK, to: (chunk + 1) * CHUNK + width, onScroll, onWidth: setWidth };
}

export function Playhead({ ppt }: { ppt: number }) {
  const { api, cursor, t } = useEditor();
  return <View pointerEvents="none" style={{ position: "absolute", left: (api.playTick ?? cursor) * ppt, top: 0, bottom: 0, width: 2, backgroundColor: t.accent, opacity: 0.85 }} />;
}

/** Ctrl/⌘ (time) or Alt (pitch) with the wheel zooms. */
export function useWheelZoom(vertical = true) {
  const { setZoomX, setZoomY } = useEditor();
  const handler = useCallback((e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; deltaY: number; preventDefault(): void }) => {
    if (!e.ctrlKey && !e.metaKey && !e.altKey) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const clamp = (z: number) => Math.max(0.15, Math.min(8, z * factor));
    if (e.altKey && vertical) setZoomY((z) => Math.max(0.5, Math.min(3, z * factor)));
    else setZoomX(clamp);
  }, [setZoomX, setZoomY, vertical]);
  return useDomEvent("wheel", handler);
}

/** Two fingers apart zoom; sideways for time, up and down for pitch. */
export function usePinch() {
  const { zoomX, zoomY, setZoomX, setZoomY } = useEditor();
  const start = useRef<{ dx: number; dy: number; x: number; y: number } | null>(null);
  const read = (e: GestureResponderEvent) => {
    const [a, b] = e.nativeEvent.touches;
    return a && b ? { dx: Math.abs(a.pageX - b.pageX), dy: Math.abs(a.pageY - b.pageY) } : null;
  };
  return {
    active: (e: GestureResponderEvent) => {
      const now = read(e);
      if (!now) { const was = start.current !== null; if (!e.nativeEvent.touches.length) start.current = null; return was; }
      if (!start.current) start.current = { ...now, x: zoomX, y: zoomY };
      const s = start.current;
      if (s.dx > 40) setZoomX(Math.max(0.15, Math.min(8, s.x * (now.dx / s.dx))));
      if (s.dy > 40) setZoomY(Math.max(0.5, Math.min(3, s.y * (now.dy / s.dy))));
      return true;
    },
    end: () => { start.current = null; },
  };
}

/**
 * Bar numbers, time signature and loop flags. Press to move the playhead, drag to select time,
 * drag a flag to move it, right press or long press for the ruler menu.
 */
export function Ruler({ width, ppt, from, to }: { width: number; ppt: number; from: number; to: number }) {
  const editor = useEditor();
  const { t, song, snap, seek, range, setRange, setDialog, setFocus, loop, apply } = editor;
  const gesture = useRef<{ x0: number; pageX: number; moved: boolean; signature: number | null; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  const tickAt = (x: number, mode: "floor" | "round" = "round") => snap(xToTick(x, ppt), mode, modifiers.shift);
  const menu = useCallback((e: { preventDefault(): void }, element: unknown) => {
    e.preventDefault();
    setDialog({ kind: "ruler", tick: snap(xToTick(localPoint(e, element).x, ppt), "floor") });
  }, [ppt, setDialog, snap]);
  const ref = useDomEvent("contextmenu", menu);

  const cancelTimer = () => { if (gesture.current?.timer) clearTimeout(gesture.current.timer); if (gesture.current) gesture.current.timer = null; };
  const bars = barsUntil(song.timeSignatures, xToTick(Math.min(width, to), ppt));
  const every = Math.max(1, Math.ceil(36 / (1920 * ppt)));
  const flag = (x: number, text: string, color: string, key: string) => (
    <View key={key} pointerEvents="none" style={{ position: "absolute", left: x, bottom: 0, height: 14, paddingHorizontal: 3, backgroundColor: color, borderTopRightRadius: 3 }}>
      <Text style={{ fontSize: 9, color: t.fg }}>{text}</Text>
    </View>
  );
  return (
    <View ref={ref}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => true}
      onResponderGrant={(e) => {
        const x = e.nativeEvent.locationX;
        const hit = song.timeSignatures.find((s) => s.tick > 0 && x >= tickToX(s.tick, ppt) - 2 && x <= tickToX(s.tick, ppt) + 26 && e.nativeEvent.locationY > METRICS.rulerHeight / 2);
        const long = setTimeout(() => { gesture.current = null; setDialog({ kind: "ruler", tick: tickAt(x, "floor") }); }, 550);
        gesture.current = { x0: x, pageX: e.nativeEvent.pageX, moved: false, signature: hit?.tick ?? null, timer: long };
      }}
      onResponderMove={(e) => {
        const g = gesture.current;
        if (!g) return;
        const dx = e.nativeEvent.pageX - g.pageX;
        if (!g.moved && Math.abs(dx) < 4) return;
        g.moved = true;
        cancelTimer();
        if (g.signature === null) {
          const a = tickAt(g.x0, "floor"), b = tickAt(g.x0 + dx);
          if (a !== b) { setRange({ start: Math.min(a, b), end: Math.max(a, b), top: 0, bottom: song.tracks.length - 1 }); setFocus("arrange"); }
        }
      }}
      onResponderRelease={(e) => {
        const g = gesture.current;
        cancelTimer();
        gesture.current = null;
        if (!g) return;
        if (g.signature !== null && g.moved) {
          const target = barsUntil(song.timeSignatures, xToTick(g.x0 + e.nativeEvent.pageX - g.pageX, ppt)).at(-1)!;
          apply({ type: "move_time_signature", from: g.signature, to: target.start });
        } else if (!g.moved) {
          setRange(null);
          seek(g.signature ?? tickAt(g.x0));
        }
      }}
      onResponderTerminate={() => { cancelTimer(); gesture.current = null; }}
      style={{ width, height: METRICS.rulerHeight, backgroundColor: t.bg1, borderBottomWidth: 1, borderBottomColor: t.border }}
    >
      {range ? <View pointerEvents="none" style={{ position: "absolute", left: range.start * ppt, width: (range.end - range.start) * ppt, top: 0, bottom: 0, backgroundColor: t.selection }} /> : null}
      {song.loop ? <View pointerEvents="none" style={{ position: "absolute", left: song.loop.start * ppt, width: (song.loop.end - song.loop.start) * ppt, top: 0, height: 4, backgroundColor: loop ? t.accent : withAlpha(t.fg, 0.3) }} /> : null}
      {bars.filter((b) => b.index % every === 0 && b.end * ppt >= from).map((b) => (
        <View key={b.start} pointerEvents="none" style={{ position: "absolute", left: tickToX(b.start, ppt), top: 0, bottom: 0, borderLeftWidth: 1, borderLeftColor: t.gridBar }}>
          <Text style={{ fontSize: 10, color: t.fg3, paddingLeft: 4, paddingTop: 3 }}>{b.index + 1}</Text>
        </View>
      ))}
      {song.timeSignatures.map((s) => flag(s.tick * ppt, `${s.numerator}/${s.denominator}`, t.bg2, `s${s.tick}`))}
      {song.loop ? [flag(song.loop.start * ppt + (song.timeSignatures.some((s) => s.tick === song.loop!.start) ? 28 : 0), "⟦", t.accentSoft, "ls"), flag(song.loop.end * ppt - 10, "⟧", t.accentSoft, "le")] : null}
      <Playhead ppt={ppt} />
    </View>
  );
}

/** A horizontally scrolling strip kept in step with a viewport. */
export function Follower({ innerRef, children }: { innerRef: RefObject<ScrollView | null>; children: ReactNode }) {
  return <ScrollView ref={innerRef} horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>{children}</ScrollView>;
}

/** Stops the browser from taking a touch drag that is meant to edit. */
export const touchStyle = (editing: boolean) => (isWeb && editing ? ({ touchAction: "none", userSelect: "none" } as object) : null);
