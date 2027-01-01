import { useCallback, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useEditor, type LaneTool } from "../editor";
import { METRICS, contentTicks, xToTick } from "../geometry";
import { localPoint, mergeRefs, useDomEvent } from "../platform";
import { Bar, Btn, Divider } from "../ui";
import { Lane } from "./lane";
import { GridLines } from "./roll-parts";
import { Follower, Ruler, useViewport } from "./timeline";

const MIN = 20, MAX = 300;

export function TempoView() {
  const { t, tr, song, narrow, zoomX, tool, laneTool, setLaneTool, events, setEvents, setFocus, apply, cursor, api, step, setDialog, canPaste, paste, copy, cut, remove, duplicate } = useEditor();
  const rulerRef = useRef<ScrollView>(null);
  const [height, setHeight] = useState(240);
  const ppt = METRICS.pixelsPerTick * zoomX * 0.5;
  const view = useViewport(ppt, [rulerRef]);
  const width = Math.round(contentTicks(song, Math.max(cursor, api.playTick ?? 0, song.tempos.at(-1)!.tick)) * ppt);
  const axis = narrow ? 40 : METRICS.keyWidth;
  const max = Math.max(MAX, ...song.tempos.map((x) => Math.ceil(x.bpm / 50) * 50));
  // One notch of the wheel changes the tempo in effect there by one.
  const wheel = useCallback((e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; deltaY: number; deltaX: number; preventDefault(): void }, element: unknown) => {
    if (e.ctrlKey || e.metaKey || e.altKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    e.preventDefault();
    const tick = xToTick(localPoint(e, element).x, ppt);
    const at = song.tempos.filter((x) => x.tick <= tick).at(-1) ?? song.tempos[0];
    apply({ type: "set_tempo", tick: at.tick, bpm: Math.max(MIN, Math.min(400, at.bpm + (e.deltaY < 0 ? 1 : -1))) });
  }, [apply, ppt, song.tempos]);
  const ref = useDomEvent("wheel", wheel);
  const selection = (action: () => void) => () => { setFocus("tempo"); action(); };

  return (
    <View style={{ flex: 1, backgroundColor: t.rollBg }}>
      <Bar t={t}>
        {tool !== "select" ? ([["pencil", "✎", "control-pencil-tool"], ["line", "╱", "control-line-tool"], ["easeIn", "◞", "curve-ease-in"], ["easeOut", "◜", "curve-ease-out"]] as [LaneTool, string, string][]).map(([value, icon, key]) => (
          <Btn key={value} t={t} label={icon} title={tr(key)} active={laneTool === value} onPress={() => setLaneTool(value)} />
        )) : null}
        <Divider t={t} />
        <Btn t={t} label={tr("cut")} disabled={!events.size} onPress={selection(cut)} />
        <Btn t={t} label={tr("copy")} disabled={!events.size} onPress={selection(copy)} />
        <Btn t={t} label={tr("paste")} disabled={!canPaste()} onPress={selection(() => paste())} />
        <Btn t={t} label={tr("duplicate")} disabled={events.size < 2} onPress={selection(duplicate)} />
        <Btn t={t} label={tr("delete")} disabled={!events.size} onPress={selection(remove)} />
        <Btn t={t} label={tr("set-value", "Set value")} disabled={!events.size} onPress={() => {
          const picked = song.tempos.filter((x) => events.has(String(x.tick)));
          if (picked.length) setDialog({ kind: "value", title: tr("tempo"), value: Math.round(picked[0].bpm), min: MIN, max: 400, apply: (bpm) => apply({ type: "add_tempos", points: picked.map((x) => ({ tick: x.tick, bpm })) }) });
        }} />
      </Bar>
      <View style={{ flexDirection: "row", height: METRICS.rulerHeight }}>
        <View style={{ width: axis, backgroundColor: t.bg1 }} />
        <Follower innerRef={rulerRef}><Ruler width={width} ppt={ppt} from={view.from} to={view.to} /></Follower>
      </View>
      <View style={{ flex: 1, flexDirection: "row" }} onLayout={(e) => setHeight(Math.max(80, e.nativeEvent.layout.height))}>
        <View style={{ width: axis, backgroundColor: t.bg1, justifyContent: "space-between", alignItems: "flex-end", padding: 3 }}>
          {[max, Math.round((max + MIN) / 2), MIN].map((v) => <Text key={v} style={{ fontSize: 9, color: t.fg3 }}>{v}</Text>)}
        </View>
        <ScrollView ref={view.ref} horizontal scrollEventThrottle={16} onScroll={view.onScroll} onLayout={(e) => view.onWidth(e.nativeEvent.layout.width)} style={{ flex: 1 }}>
          <View ref={mergeRefs(ref)} style={{ width, height }}>
            <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, bottom: 0 }}>
              <GridLines t={t} song={song} ppt={ppt} step={1920} bars from={view.from} to={Math.min(width, view.to)} />
            </View>
            <View style={{ position: "absolute", left: 0, top: 0, opacity: 0.92 }}>
              <Lane points={song.tempos.map((x) => ({ id: String(x.tick), tick: x.tick, value: x.bpm }))} min={MIN} max={max} height={height} width={width} ppt={ppt} from={view.from} to={view.to} color={t.accent}
                tool={tool === "select" ? "select" : laneTool} selected={events} label={(v) => `${v} BPM`}
                onSelect={(ids) => { setFocus("tempo"); setEvents(new Set(ids)); }}
                onDraw={(points, lo, hi) => {
                  const gone = song.tempos.filter((x) => x.tick >= lo && x.tick <= hi && x.tick !== 0).map((x) => x.tick);
                  const add = { type: "add_tempos" as const, points: points.map((q) => ({ tick: q.tick, bpm: q.value })).slice(0, 512) };
                  apply(gone.length ? { type: "batch", operations: [{ type: "remove_tempos", ticks: gone }, add] } : add);
                }}
                onRamp={(a, b, startBpm, endBpm, curve) => apply({ type: "draw_tempo", from: a, to: b, step, startBpm, endBpm, curve })}
                onChange={(points) => {
                  const old = points.map((q) => Number(q.id));
                  apply({ type: "batch", operations: [{ type: "remove_tempos", ticks: old }, { type: "add_tempos", points: points.map((q) => ({ tick: q.tick, bpm: q.value })) }] });
                  setEvents(new Set(points.map((q) => String(q.tick))));
                }} />
            </View>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}
