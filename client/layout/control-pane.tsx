/** The lane under the piano roll: velocity, pitch bend, controllers or lyrics. */
import type { RefObject } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { newId } from "../../shared/operations";
import type { SingleOperation, Track } from "../../shared/song";
import { laneKey, useEditor, type LaneMode, type LaneTool } from "../editor";
import { Btn, Divider } from "../ui";
import { Lane } from "./lane";
import { Follower, Playhead } from "./timeline";

export const controllerName = (controller: number): string =>
  ({ 1: "Modulation", 7: "Volume", 8: "Balance", 10: "Panpot", 11: "Expression", 64: "Hold Pedal", 71: "Resonance", 72: "Release", 73: "Attack", 74: "Cutoff", 91: "Reverb", 93: "Chorus", 94: "Delay" })[controller] ?? `CC${controller}`;

export function ControlPane({ track, scrollRef, keyWidth, width, ppt, from, to, color, height }: {
  track: Track; scrollRef: RefObject<ScrollView | null>; keyWidth: number; width: number; ppt: number; from: number; to: number; color: string; height: number;
}) {
  const editor = useEditor();
  const { t, tr, apply, lane, setLane, laneTool, setLaneTool, tool, events, setEvents, selected, setSelected, setFocus, preferences, setDialog, draw, cursor } = editor;
  const controller = lane.startsWith("cc") ? Number(lane.slice(2)) : undefined;
  const kind = controller === undefined ? "pitchBend" : "controller";
  const max = kind === "controller" ? 127 : 16383;
  const inLane = track.events.filter((e) => laneKey(e) === lane);
  const name = (mode: LaneMode) => (mode === "velocity" ? tr("velocity", "Velocity") : mode === "pitchBend" ? tr("pitch-bend", "Pitch Bend") : mode === "lyrics" ? tr("lyrics", "Lyrics") : tr(controllerName(Number(mode.slice(2))).toLowerCase().replace(" ", "-"), controllerName(Number(mode.slice(2)))));
  const event = (tick: number, value: number) => ({ id: newId(), tick, type: kind, ...(controller === undefined ? {} : { controller }), value }) as const;
  const remove = (ids: string[]): SingleOperation[] => (ids.length ? [{ type: "remove_events", trackId: track.id, eventIds: ids }] : []);
  const height_ = height - 28;

  return (
    <View style={{ borderTopWidth: 1, borderTopColor: t.border }}>
      <ScrollView horizontal style={{ flexGrow: 0, height: 28, backgroundColor: t.bg1 }} contentContainerStyle={{ alignItems: "center", gap: 2, paddingHorizontal: 6 }}>
        {preferences.lanes.map((mode) => <Btn key={mode} t={t} label={name(mode)} active={mode === lane} onPress={() => { setLane(mode); setEvents(new Set()); }} />)}
        <Btn t={t} label="…" title="Choose lanes" onPress={() => setDialog({ kind: "lanes" })} />
        {lane !== "velocity" && lane !== "lyrics" && tool !== "select" ? (
          <>
            <Divider t={t} />
            {([["pencil", "✎", "control-pencil-tool"], ["line", "╱", "control-line-tool"], ["easeIn", "◞", "curve-ease-in"], ["easeOut", "◜", "curve-ease-out"]] as [LaneTool, string, string][]).map(([value, icon, key]) => (
              <Btn key={value} t={t} label={icon} title={tr(key)} active={laneTool === value} onPress={() => setLaneTool(value)} />
            ))}
          </>
        ) : null}
        {events.size && lane !== "lyrics" && lane !== "velocity" ? (
          <Btn t={t} label={tr("set-value", "Set value")} onPress={() => {
            const first = inLane.find((e) => events.has(e.id));
            if (!first) return;
            const centre = kind === "pitchBend" ? 8192 : 0;
            setDialog({ kind: "value", title: name(lane), value: first.value - centre, min: -centre, max: max - centre, apply: (v) => apply({ type: "update_events", trackId: track.id, events: inLane.filter((e) => events.has(e.id)).map((e) => ({ id: e.id, value: v + centre })) }) });
          }} />
        ) : null}
      </ScrollView>
      <View style={{ flexDirection: "row", height: height_ }}>
        <View style={{ width: keyWidth, backgroundColor: t.bg1, borderRightWidth: 1, borderRightColor: t.border, justifyContent: "space-between", alignItems: "flex-end", padding: 2 }}>
          {lane === "lyrics" ? null : (
            <>
              <Text style={{ fontSize: 9, color: t.fg3 }}>{kind === "pitchBend" && lane !== "velocity" ? "+8192" : "127"}</Text>
              <Text style={{ fontSize: 9, color: t.fg3 }}>{kind === "pitchBend" && lane !== "velocity" ? "-8192" : "0"}</Text>
            </>
          )}
        </View>
        <Follower innerRef={scrollRef}>
          {lane === "lyrics" ? (
            <View
              accessibilityLabel="Lyrics lane"
              onStartShouldSetResponder={() => true}
              onResponderRelease={(e) => {
                const x = e.nativeEvent.locationX;
                const hit = inLane.find((l) => x >= l.tick * ppt - 4 && x <= l.tick * ppt + Math.max(20, (l.text?.length ?? 1) * 7));
                setDialog({ kind: "lyric", tick: hit?.tick ?? editor.snap(x / ppt, "floor"), eventId: hit?.id });
              }}
              style={{ width, height: height_, backgroundColor: t.rollBg }}
            >
              {inLane.filter((l) => l.tick * ppt >= from - 100 && l.tick * ppt <= to).map((l) => <Text key={l.id} pointerEvents="none" numberOfLines={1} style={{ position: "absolute", left: l.tick * ppt, top: 8, fontSize: 12, color: t.fg }}>{l.text}</Text>)}
              <Playhead ppt={ppt} />
            </View>
          ) : lane === "velocity" ? (
            <Lane bars points={track.notes.map((n) => ({ id: n.id, tick: n.tick, value: n.velocity }))} min={0} max={127} height={height_} width={width} ppt={ppt} from={from} to={to} color={color}
              tool={laneTool} selected={selected} onSelect={(ids) => { setFocus("notes"); setSelected(new Set(ids)); }} label={String}
              onDraw={() => undefined} onRamp={() => undefined}
              onChange={(points) => {
                const notes = points.map((q) => ({ id: q.id, velocity: Math.max(1, q.value) }));
                draw.current.velocity = notes[0].velocity;
                apply({ type: "update_notes", trackId: track.id, notes });
              }} />
          ) : (
            <Lane points={inLane.map((e) => ({ id: e.id, tick: e.tick, value: e.value }))} min={0} max={max} height={height_} width={width} ppt={ppt} from={from} to={to} color={color}
              tool={tool === "select" ? "select" : laneTool} selected={events}
              label={(v) => String(kind === "pitchBend" ? v - 8192 : v)}
              onSelect={(ids) => { setFocus("lane"); setEvents(new Set(ids)); }}
              onDraw={(points, lo, hi) => {
                setFocus("lane");
                apply({ type: "batch", operations: [...remove(inLane.filter((e) => e.tick >= lo && e.tick <= hi).map((e) => e.id)), { type: "add_events", trackId: track.id, events: points.map((q) => event(q.tick, q.value)) }] });
              }}
              onRamp={(a, b, startValue, endValue, curve) => apply({ type: "draw_events", trackId: track.id, kind, controller, from: a, to: b, step: editor.step, startValue, endValue, curve })}
              onChange={(points) => apply({ type: "update_events", trackId: track.id, events: points.map((q) => ({ id: q.id, tick: q.tick, value: q.value })) })} />
          )}
        </Follower>
      </View>
      {lane !== "velocity" && lane !== "lyrics" && !events.size ? (
        <View style={{ position: "absolute", right: 4, top: 30, flexDirection: "row", gap: 2 }}>
          {[max, Math.round((max + 1) / 2), 0].map((value) => (
            <Pressable key={value} accessibilityLabel={`Set ${value} at the playhead`} onPress={() => apply({ type: "add_events", trackId: track.id, events: [event(cursor, value)] })} style={{ paddingHorizontal: 4, borderRadius: 4, backgroundColor: t.bg2 }}>
              <Text style={{ fontSize: 9, color: t.fg3 }}>{kind === "pitchBend" ? value - 8192 : value}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
