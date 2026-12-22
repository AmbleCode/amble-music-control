import { useEffect, useRef } from "react";
import { ScrollView, View } from "react-native";
import type { Operation, Track } from "../../shared/song";
import { METRICS, pitchToY } from "../geometry";
import type { EditorTokens } from "../theme";
import { trackColor } from "../theme";
import type { MusicApi } from "../session";
import { NoteGrid } from "./note-grid";
import { GridBackground, Keyboard, Ruler, VelocityLane } from "./roll-parts";
import type { Tool } from "./toolbar";

export function PianoRoll({ t, api, track, tool, grid, ppt, keyHeight, width, selected, onSelect, cursor, onSeek }: {
  t: EditorTokens; api: MusicApi; track: Track; tool: Tool; grid: number; ppt: number; keyHeight: number; width: number;
  selected: ReadonlySet<string>; onSelect(ids: string[]): void; cursor: number; onSeek(tick: number): void;
}) {
  const rulerRef = useRef<ScrollView>(null);
  const velRef = useRef<ScrollView>(null);
  const vertRef = useRef<ScrollView>(null);
  const { tracks } = api.song;
  const index = tracks.findIndex((x) => x.id === track.id);
  const color = trackColor(index, track.color);
  const ghosts = tracks.filter((x) => x.id !== track.id).map((x) => ({ notes: x.notes, color: trackColor(tracks.indexOf(x), x.color) }));
  const op = (operation: Operation) => api.apply(operation);

  // Open centred on the notes (or middle C).
  const firstPitch = track.notes.length ? track.notes.reduce((s, n) => s + n.pitch, 0) / track.notes.length : 60;
  useEffect(() => { vertRef.current?.scrollTo({ y: Math.max(0, pitchToY(firstPitch, keyHeight) - 120), animated: false }); }, [track.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const sync = (x: number) => { rulerRef.current?.scrollTo({ x, animated: false }); velRef.current?.scrollTo({ x, animated: false }); };
  const corner = <View style={{ width: METRICS.keyWidth, backgroundColor: t.bg1, borderRightWidth: 1, borderRightColor: t.border }} />;
  return (
    <View style={{ flex: 1, minWidth: 0, backgroundColor: t.rollBg }}>
      <View style={{ flexDirection: "row", height: METRICS.rulerHeight }}>
        {corner}
        <ScrollView ref={rulerRef} horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
          <Ruler t={t} song={api.song} width={width} ppt={ppt} cursor={cursor} playTick={api.playTick} onSeek={onSeek} />
        </ScrollView>
      </View>
      <ScrollView ref={vertRef} style={{ flex: 1 }}>
        <View style={{ flexDirection: "row" }}>
          <Keyboard t={t} keyHeight={keyHeight} />
          <ScrollView horizontal scrollEventThrottle={16} onScroll={(e) => sync(e.nativeEvent.contentOffset.x)} style={{ flex: 1 }}>
            <View style={{ width, height: (METRICS.maxPitch + 1) * keyHeight }}>
              <GridBackground t={t} song={api.song} width={width} ppt={ppt} keyHeight={keyHeight} grid={grid} />
              <NoteGrid t={t} track={track} ghosts={ghosts} color={color} tool={tool} ppt={ppt} keyHeight={keyHeight} grid={grid} width={width} selected={selected} cursor={cursor} playTick={api.playTick} onSelect={onSelect} onOperation={op} />
            </View>
          </ScrollView>
        </View>
      </ScrollView>
      <View style={{ flexDirection: "row", height: METRICS.velocityHeight, borderTopWidth: 1, borderTopColor: t.border }}>
        {corner}
        <ScrollView ref={velRef} horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
          <VelocityLane t={t} notes={track.notes} selected={selected} width={width} ppt={ppt} color={color} onCommit={(notes) => op({ type: "update_notes", trackId: track.id, notes })} />
        </ScrollView>
      </View>
    </View>
  );
}
