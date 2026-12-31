/** A graph of values over time: controllers, pitch bend and tempo as points, velocity as bars. */
import { useCallback, useRef, useState } from "react";
import { Text, View, type GestureResponderEvent } from "react-native";
import { curveAt } from "../../shared/operations";
import { useEditor, type LaneTool } from "../editor";
import { xToTick } from "../geometry";
import { localPoint, modifiers, useDomEvent } from "../platform";
import { withAlpha } from "../theme";
import { Playhead, touchStyle } from "./timeline";

export interface LanePoint { id: string; tick: number; value: number }
export interface LaneProps {
  points: LanePoint[];
  min: number; max: number; height: number; width: number; ppt: number; from: number; to: number; color: string;
  /** Bars (velocity) keep their place; points can be moved, drawn and removed. */
  bars?: boolean;
  tool: LaneTool | "select";
  selected: ReadonlySet<string>;
  onSelect(ids: string[]): void;
  /** Freehand points replace whatever lay between `lo` and `hi`. */
  onDraw(points: { tick: number; value: number }[], lo: number, hi: number): void;
  onRamp(from: number, to: number, startValue: number, endValue: number, curve: "linear" | "easeIn" | "easeOut"): void;
  onChange(points: LanePoint[]): void;
  label(value: number): string;
}

type Gesture =
  | { kind: "free"; values: Map<number, number>; x: number; y: number }
  | { kind: "ramp"; tick: number; value: number }
  | { kind: "move"; anchor: LanePoint; points: LanePoint[]; x0: number; y0: number; moved: boolean }
  | { kind: "box"; x0: number }
  | { kind: "bar"; anchor: LanePoint | null; points: LanePoint[]; x0: number; y0: number }
  | null;

export function Lane(p: LaneProps) {
  const { t, snap, step, setDialog } = useEditor();
  const gesture = useRef<Gesture>(null);
  const origin = useRef({ pageX: 0, pageY: 0, x: 0, y: 0 });
  const [draft, setDraft] = useState<LanePoint[] | null>(null);
  const [box, setBox] = useState<{ x: number; width: number } | null>(null);
  const span = p.max - p.min;
  const clamp = (v: number) => Math.round(Math.max(p.min, Math.min(p.max, v)));
  const valueAt = (y: number) => clamp(p.min + ((p.height - y) / p.height) * span);
  const yOf = (value: number) => p.height - ((value - p.min) / span) * p.height;
  const near = (x: number, y: number) => {
    let best: LanePoint | null = null;
    let distance = p.bars ? 7 : 10;
    for (const point of p.points) {
      const d = p.bars ? Math.abs(point.tick * p.ppt + 2 - x) : Math.hypot(point.tick * p.ppt - x, yOf(point.value) - y);
      if (d < distance) { best = point; distance = d; }
    }
    return best;
  };
  const tickOf = (x: number, mode: "floor" | "round" = "round") => snap(Math.max(0, xToTick(x, p.ppt)), mode, modifiers.shift);

  /** Adds a freehand value for every grid step the pointer crossed since the last move. */
  const sweep = (g: Extract<Gesture, { kind: "free" }>, x: number, y: number) => {
    const a = tickOf(g.x), b = tickOf(x);
    const spacing = Math.max(1, Math.min(step, 480));
    for (let tick = Math.min(a, b); tick <= Math.max(a, b); tick += spacing) {
      const ratio = b === a ? 1 : (tick - a) / (b - a);
      g.values.set(tick, valueAt(g.y + (y - g.y) * ratio));
    }
    g.x = x; g.y = y;
    setDraft([...g.values].map(([tick, value]) => ({ id: `d${tick}`, tick, value })));
  };

  const start = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y, pageX, pageY } = e.nativeEvent;
    origin.current = { pageX, pageY, x, y };
    const hit = near(x, y);
    if (p.bars) {
      const points = hit && p.selected.has(hit.id) ? p.points.filter((q) => p.selected.has(q.id)) : hit ? [hit] : [];
      gesture.current = { kind: "bar", anchor: hit, points, x0: x, y0: y };
      if (hit) setDraft(points.map((q) => ({ ...q, value: q.id === hit.id ? valueAt(y) : clamp(q.value + valueAt(y) - hit.value) })));
    } else if (p.tool === "select") {
      if (hit) {
        const ids = p.selected.has(hit.id) ? p.selected : new Set([hit.id]);
        p.onSelect([...ids]);
        gesture.current = { kind: "move", anchor: hit, points: p.points.filter((q) => ids.has(q.id)), x0: x, y0: y, moved: false };
      } else {
        gesture.current = { kind: "box", x0: x };
        p.onSelect([]);
      }
    } else if (p.tool === "pencil") {
      // A click lands exactly where it was pressed; dragging follows the grid.
      const tick = Math.round(xToTick(x, p.ppt));
      const g: Gesture = { kind: "free", values: new Map([[tick, valueAt(y)]]), x, y };
      gesture.current = g;
      setDraft([{ id: `d${tick}`, tick, value: valueAt(y) }]);
    } else {
      gesture.current = { kind: "ramp", tick: tickOf(x, "floor"), value: valueAt(y) };
      setDraft([{ id: "r", tick: tickOf(x, "floor"), value: valueAt(y) }]);
    }
  };

  const move = (e: GestureResponderEvent) => {
    const g = gesture.current;
    if (!g) return;
    const x = origin.current.x + e.nativeEvent.pageX - origin.current.pageX;
    const y = origin.current.y + e.nativeEvent.pageY - origin.current.pageY;
    if (g.kind === "free") {
      if (Math.abs(x - origin.current.x) < 3 && g.values.size === 1) return;
      sweep(g, x, y);
    } else if (g.kind === "ramp") {
      const end = tickOf(x), endValue = valueAt(y);
      const points: LanePoint[] = [];
      const lo = Math.min(g.tick, end), hi = Math.max(g.tick, end);
      const [a, b] = g.tick <= end ? [g.value, endValue] : [endValue, g.value];
      const curve = p.tool === "easeIn" || p.tool === "easeOut" ? p.tool : "linear";
      for (let tick = lo; tick <= hi && points.length < 500; tick += step) points.push({ id: `r${tick}`, tick, value: Math.round(a + (b - a) * curveAt(curve, hi === lo ? 1 : (tick - lo) / (hi - lo))) });
      setDraft(points);
    } else if (g.kind === "move") {
      if (!g.moved && Math.abs(x - g.x0) < 3 && Math.abs(y - g.y0) < 3) return;
      g.moved = true;
      const shift = Math.max(tickOf(g.anchor.tick * p.ppt + x - g.x0) - g.anchor.tick, -Math.min(...g.points.map((q) => q.tick)));
      const delta = ((g.y0 - y) / p.height) * span;
      setDraft(g.points.map((q) => ({ ...q, tick: q.tick + shift, value: clamp(q.value + delta) })));
    } else if (g.kind === "box") {
      const lo = Math.min(g.x0, x), hi = Math.max(g.x0, x);
      setBox({ x: lo, width: hi - lo });
      p.onSelect(p.points.filter((q) => q.tick * p.ppt >= lo - 2 && q.tick * p.ppt <= hi).map((q) => q.id));
    } else if (g.anchor && Math.abs(x - g.x0) < 6) {
      const anchor = g.anchor;
      setDraft(g.points.map((q) => ({ ...q, value: q.id === anchor.id ? valueAt(y) : clamp(q.value + valueAt(y) - anchor.value) })));
    } else {
      // Drawing across the bars gives each one the height of the line where its note starts.
      g.anchor = null;
      const lo = Math.min(g.x0, x), hi = Math.max(g.x0, x);
      const crossed = p.points.filter((q) => q.tick * p.ppt >= lo - 2 && q.tick * p.ppt <= hi + 2 && (!p.selected.size || p.selected.has(q.id)));
      setDraft(crossed.map((q) => ({ ...q, value: valueAt(g.y0 + (y - g.y0) * (hi === lo ? 1 : (q.tick * p.ppt - g.x0) / (x - g.x0))) })));
    }
  };

  const end = () => {
    const g = gesture.current;
    gesture.current = null;
    if (draft?.length) {
      if (g?.kind === "free") p.onDraw(draft.map(({ tick, value }) => ({ tick, value })), Math.min(...draft.map((q) => q.tick)), Math.max(...draft.map((q) => q.tick)));
      else if (g?.kind === "ramp") {
        const curve = p.tool === "easeIn" || p.tool === "easeOut" ? p.tool : "linear";
        const first = draft[0], last = draft[draft.length - 1];
        const forward = first.tick === g.tick;
        if (draft.length === 1) p.onDraw([{ tick: first.tick, value: first.value }], first.tick, first.tick);
        else p.onRamp(forward ? first.tick : last.tick, forward ? last.tick : first.tick, forward ? first.value : last.value, forward ? last.value : first.value, curve);
      } else if ((g?.kind === "move" && g.moved) || g?.kind === "bar") p.onChange(draft);
    }
    setDraft(null);
    setBox(null);
  };

  const context = useCallback((e: { preventDefault(): void }, element: unknown) => {
    e.preventDefault();
    const point = localPoint(e, element);
    const hit = near(point.x, point.y);
    if (hit && !p.selected.has(hit.id)) p.onSelect([hit.id]);
    setDialog({ kind: "edit" });
  }, [p, setDialog]); // eslint-disable-line react-hooks/exhaustive-deps
  const ref = useDomEvent("contextmenu", context);

  const drafted = new Map((draft ?? []).map((q) => [q.id, q]));
  const moving = gesture.current?.kind === "move" || gesture.current?.kind === "bar";
  const shown = (moving ? p.points.map((q) => drafted.get(q.id) ?? q) : p.points).filter((q) => q.tick * p.ppt <= p.to).sort((a, b) => a.tick - b.tick);
  const visible = shown.filter((q, i) => (shown[i + 1]?.tick ?? Infinity) * p.ppt >= p.from);
  return (
    <View ref={ref}
      accessibilityLabel="Value graph"
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={start} onResponderMove={move} onResponderRelease={end} onResponderTerminate={() => { gesture.current = null; setDraft(null); setBox(null); }}
      style={[{ width: p.width, height: p.height, backgroundColor: t.rollBg }, touchStyle(true)]}
    >
      {visible.map((q, i) => {
        const x = q.tick * p.ppt, y = yOf(q.value), active = p.selected.has(q.id);
        if (p.bars) return <View key={q.id} pointerEvents="none" style={{ position: "absolute", left: x, bottom: 0, width: 4, height: Math.max(1, p.height - y), backgroundColor: active ? t.fg : p.color, opacity: 0.5 + 0.5 * (q.value / 127), borderRadius: 1 }} />;
        const next = visible[i + 1];
        return (
          <View key={q.id} pointerEvents="none" style={{ position: "absolute", left: x, top: 0 }}>
            <View style={{ position: "absolute", top: y - 1, width: ((next ? next.tick : p.to / p.ppt) - q.tick) * p.ppt, height: 2, backgroundColor: withAlpha(p.color, 0.6) }} />
            <View style={{ position: "absolute", left: -4, top: y - 4, width: 8, height: 8, borderRadius: 4, backgroundColor: active ? t.fg : p.color }} />
          </View>
        );
      })}
      {draft && !moving ? draft.map((q) => <View key={q.id} pointerEvents="none" style={{ position: "absolute", left: q.tick * p.ppt - 3, top: yOf(q.value) - 3, width: 6, height: 6, borderRadius: 3, backgroundColor: t.fg }} />) : null}
      {draft?.length ? <Text pointerEvents="none" style={{ position: "absolute", left: draft[draft.length - 1].tick * p.ppt + 8, top: 2, fontSize: 10, color: t.fg }}>{p.label(draft[draft.length - 1].value)}</Text> : null}
      {box ? <View pointerEvents="none" style={{ position: "absolute", left: box.x, width: box.width, top: 0, bottom: 0, backgroundColor: t.selection }} /> : null}
      <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, height: 1, backgroundColor: withAlpha(t.fg, 0.1) }} />
      <Playhead ppt={p.ppt} />
    </View>
  );
}
