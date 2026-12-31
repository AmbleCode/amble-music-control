import { memo, useRef } from "react";
import { Text, View } from "react-native";
import { Scale } from "../../shared/scale";
import type { Song, Track } from "../../shared/song";
import { useEditor } from "../editor";
import { METRICS, gridLines, isBlackKey, pitchName, pitchToY } from "../geometry";
import type { EditorTokens } from "../theme";
import { touchStyle } from "./timeline";

/** Piano keys: press or drag to hear them, long press to select that pitch. */
export function Keyboard({ keyHeight, width, track }: { keyHeight: number; width: number; track: Track }) {
  const { t, api, setSelected, setFocus, scale } = useEditor();
  const held = useRef<{ pitch: number; release(): void; timer: ReturnType<typeof setTimeout> } | null>(null);
  const top = useRef(0);
  const stop = () => { if (!held.current) return; held.current.release(); clearTimeout(held.current.timer); held.current = null; };
  const play = (y: number) => {
    const pitch = Math.max(0, Math.min(127, METRICS.maxPitch - Math.floor(y / keyHeight)));
    if (held.current?.pitch === pitch) return;
    stop();
    held.current = {
      pitch,
      release: api.player.preview(track, pitch),
      timer: setTimeout(() => { setFocus("notes"); setSelected(new Set(track.notes.filter((n) => n.pitch === pitch).map((n) => n.id))); }, 700),
    };
  };
  const rows = [];
  for (let pitch = METRICS.maxPitch; pitch >= 0; pitch--) {
    const black = isBlackKey(pitch);
    const inScale = scale && Scale.getIntegerNotation(scale.name).includes((pitch - scale.root + 120) % 12);
    rows.push(
      <View key={pitch} pointerEvents="none" style={{ height: keyHeight, justifyContent: "center", backgroundColor: black ? t.blackKey : t.whiteKey, borderBottomWidth: 1, borderBottomColor: t.border, width: black ? width * 0.64 : width }}>
        {inScale ? <View style={{ position: "absolute", left: 4, width: 6, height: 6, borderRadius: 3, backgroundColor: t.accent }} /> : null}
        {pitch % 12 === 0 ? <Text numberOfLines={1} style={{ fontSize: 9, color: t.keyInk, textAlign: "right", paddingRight: 4 }}>{pitchName(pitch)}</Text> : null}
      </View>,
    );
  }
  return (
    <View
      accessibilityLabel="Piano keys"
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => { top.current = e.nativeEvent.pageY - e.nativeEvent.locationY; play(e.nativeEvent.locationY); }}
      onResponderMove={(e) => play(e.nativeEvent.pageY - top.current)}
      onResponderRelease={stop}
      onResponderTerminate={stop}
      style={[{ width, backgroundColor: t.whiteKey }, touchStyle(true)]}
    >
      {rows}
    </View>
  );
}

export const GridBackground = memo(function GridBackground({ t, song, ppt, keyHeight, step, from, to, scale }: {
  t: EditorTokens; song: Pick<Song, "timeSignatures">; ppt: number; keyHeight: number; step: number; from: number; to: number; scale: { root: number; name: Scale } | null;
}) {
  const notes = scale ? Scale.getIntegerNotation(scale.name) : null;
  const rows = [];
  for (let pitch = METRICS.maxPitch; pitch >= 0; pitch--) {
    const inScale = notes?.includes((pitch - scale!.root + 120) % 12);
    rows.push(<View key={pitch} style={{ position: "absolute", left: from, width: to - from, top: pitchToY(pitch, keyHeight), height: keyHeight, backgroundColor: inScale ? t.accentSoft : isBlackKey(pitch) ? t.blackRow : t.whiteRow, borderBottomWidth: pitch % 12 === 0 ? 1 : 0, borderBottomColor: t.gridBeat }} />);
  }
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, bottom: 0 }}>
      {rows}
      <GridLines t={t} song={song} ppt={ppt} step={step} from={from} to={to} />
    </View>
  );
});

export function GridLines({ t, song, ppt, step, from, to, bars }: { t: EditorTokens; song: Pick<Song, "timeSignatures">; ppt: number; step: number; from: number; to: number; bars?: boolean }) {
  const colors = { bar: t.gridBar, beat: t.gridBeat, grid: t.gridStep };
  // Lines that would sit closer than 6 px are left out.
  const lines = gridLines(Math.max(0, from / ppt), to / ppt, step, song.timeSignatures, bars ? Infinity : 6 / ppt).filter((l) => l.tick * ppt >= from);
  return <>{lines.map((l) => <View key={l.tick} pointerEvents="none" style={{ position: "absolute", left: l.tick * ppt, top: 0, bottom: 0, width: 1, backgroundColor: colors[l.kind] }} />)}</>;
}
