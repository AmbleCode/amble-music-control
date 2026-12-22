import { useRef, useState } from "react";
import { Text, View, type GestureResponderEvent } from "react-native";
import type { Note, Song } from "../../shared/song";
import { METRICS, gridLines, isBlackKey, pitchName, pitchToY, tickToX, ticksPerBar, velocityToHeight, xToTick, yToVelocity } from "../geometry";
import type { EditorTokens } from "../theme";
import { withAlpha } from "../theme";

export function Keyboard({ t, keyHeight }: { t: EditorTokens; keyHeight: number }) {
  const rows = [];
  for (let pitch = METRICS.maxPitch; pitch >= 0; pitch--) {
    const black = isBlackKey(pitch);
    rows.push(
      <View key={pitch} style={{ height: keyHeight, justifyContent: "center", backgroundColor: black ? t.blackKey : t.whiteKey, borderBottomWidth: 1, borderBottomColor: t.border, marginRight: black ? 0 : 0, width: black ? METRICS.keyWidth * 0.64 : METRICS.keyWidth }}>
        {pitch % 12 === 0 ? <Text numberOfLines={1} style={{ fontSize: 9, color: t.keyInk, textAlign: "right", paddingRight: 4, marginLeft: METRICS.keyWidth * 0.2 }}>{pitchName(pitch)}</Text> : null}
      </View>,
    );
  }
  return <View style={{ width: METRICS.keyWidth, backgroundColor: t.whiteKey }}>{rows}</View>;
}

export function GridBackground({ t, song, width, ppt, keyHeight, grid }: { t: EditorTokens; song: Song; width: number; ppt: number; keyHeight: number; grid: number }) {
  const { numerator, denominator } = song.timeSignature;
  // Skip lines that would sit closer than 6 px; bars and beats always stay.
  const lines = gridLines(0, width / ppt, grid, numerator, denominator).filter((l) => l.kind !== "grid" || grid * ppt >= 6);
  const colors = { bar: t.gridBar, beat: t.gridBeat, grid: t.gridStep };
  const rows = [];
  for (let pitch = METRICS.maxPitch; pitch >= 0; pitch--) {
    rows.push(<View key={pitch} style={{ position: "absolute", left: 0, right: 0, top: pitchToY(pitch, keyHeight), height: keyHeight, backgroundColor: isBlackKey(pitch) ? t.blackRow : t.whiteRow, borderBottomWidth: pitch % 12 === 0 ? 1 : 0, borderBottomColor: t.gridBeat }} />);
  }
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width, height: (METRICS.maxPitch + 1) * keyHeight }}>
      {rows}
      {lines.map((l) => <View key={l.tick} style={{ position: "absolute", left: tickToX(l.tick, ppt), top: 0, bottom: 0, width: 1, backgroundColor: colors[l.kind] }} />)}
    </View>
  );
}

export function Ruler({ t, song, width, ppt, cursor, playTick, onSeek }: { t: EditorTokens; song: Song; width: number; ppt: number; cursor: number; playTick: number | null; onSeek(tick: number): void }) {
  const { numerator, denominator } = song.timeSignature;
  const bar = ticksPerBar(numerator, denominator);
  const every = Math.max(1, Math.ceil(40 / (bar * ppt)));
  const marks = [];
  for (let i = 0; i * bar <= width / ppt; i += every) marks.push(i);
  const seek = (e: GestureResponderEvent) => onSeek(Math.max(0, Math.round(xToTick(e.nativeEvent.locationX, ppt))));
  return (
    <View onStartShouldSetResponder={() => true} onResponderGrant={seek} onResponderMove={seek} style={{ width, height: METRICS.rulerHeight, backgroundColor: t.bg1, borderBottomWidth: 1, borderBottomColor: t.border }}>
      {marks.map((i) => (
        <View key={i} pointerEvents="none" style={{ position: "absolute", left: tickToX(i * bar, ppt), top: 0, bottom: 0, borderLeftWidth: 1, borderLeftColor: t.gridBar }}>
          <Text style={{ fontSize: 10, color: t.fg3, paddingLeft: 4, paddingTop: 2 }}>{i + 1}</Text>
        </View>
      ))}
      <View pointerEvents="none" style={{ position: "absolute", left: tickToX(playTick ?? cursor, ppt), top: 0, bottom: 0, width: 2, backgroundColor: t.accent }} />
    </View>
  );
}

/** One bar per note of the active track; drag a bar up or down to set its velocity. */
export function VelocityLane({ t, notes, selected, width, ppt, color, onCommit }: {
  t: EditorTokens; notes: readonly Note[]; selected: ReadonlySet<string>; width: number; ppt: number; color: string;
  onCommit(patches: { id: string; velocity: number }[]): void;
}) {
  const H = METRICS.velocityHeight;
  const [draft, setDraft] = useState<Map<string, number> | null>(null);
  const pick = (x: number) => {
    let best: Note | null = null;
    let bestDist = 7;
    for (const n of notes) {
      const d = Math.abs(tickToX(n.tick, ppt) + 2 - x);
      if (d < bestDist) { best = n; bestDist = d; }
    }
    return best;
  };
  const setFrom = (e: GestureResponderEvent, target: Note | null) => {
    if (!target) return;
    const v = yToVelocity(e.nativeEvent.locationY, H);
    const ids = selected.has(target.id) ? [...selected] : [target.id];
    setDraft(new Map(ids.map((id) => [id, v])));
  };
  const hit = useRef<Note | null>(null);
  return (
    <View
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => { hit.current = pick(e.nativeEvent.locationX); setFrom(e, hit.current); }}
      onResponderMove={(e) => setFrom(e, pick(e.nativeEvent.locationX) ?? hit.current)}
      onResponderRelease={() => { if (draft) onCommit([...draft].map(([id, velocity]) => ({ id, velocity }))); setDraft(null); }}
      onResponderTerminate={() => setDraft(null)}
      style={{ width, height: H, backgroundColor: t.rollBg }}
    >
      {notes.map((n) => {
        const v = draft?.get(n.id) ?? n.velocity;
        const h = velocityToHeight(v, H);
        return <View key={n.id} pointerEvents="none" style={{ position: "absolute", left: tickToX(n.tick, ppt), bottom: 0, width: 4, height: h, backgroundColor: selected.has(n.id) ? t.fg : color, opacity: 0.5 + 0.5 * (v / 127), borderRadius: 1 }} />;
      })}
      <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, height: 1, backgroundColor: withAlpha(t.fg, 0.1) }} />
    </View>
  );
}
