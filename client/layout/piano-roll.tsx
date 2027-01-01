import { useEffect, useRef } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { gmProgramNames } from "../../shared/gm";
import { useEditor } from "../editor";
import { METRICS, contentTicks, pitchToY } from "../geometry";
import { mergeRefs } from "../platform";
import { trackColor } from "../theme";
import { ControlPane } from "./control-pane";
import { NoteGrid } from "./note-grid";
import { GridBackground, Keyboard } from "./roll-parts";
import { Follower, Ruler, useViewport, useWheelZoom } from "./timeline";

export function PianoRoll() {
  const editor = useEditor();
  const { t, tr, song, track, trackIndex, narrow, zoomX, zoomY, hidden, step, scale, cursor, api, setDialog } = editor;
  const rulerRef = useRef<ScrollView>(null);
  const laneRef = useRef<ScrollView>(null);
  const flagsRef = useRef<ScrollView>(null);
  const vertical = useRef<ScrollView>(null);
  const size = useRef(400);
  const ppt = METRICS.pixelsPerTick * zoomX;
  const keyHeight = Math.round(METRICS.keyHeight * zoomY);
  const keyWidth = narrow ? 40 : METRICS.keyWidth;
  const view = useViewport(ppt, [rulerRef, laneRef, flagsRef]);
  const wheel = useWheelZoom();
  const width = Math.round(contentTicks(song, Math.max(cursor, api.playTick ?? 0)) * ppt);

  // Open centred on the notes (or middle C).
  const centre = () => {
    if (!track) return;
    const pitch = track.notes.length ? track.notes.reduce((s, n) => s + n.pitch, 0) / track.notes.length : track.isDrums ? 42 : 60;
    vertical.current?.scrollTo({ y: Math.max(0, pitchToY(pitch, keyHeight) - size.current / 2), animated: false });
  };
  useEffect(centre, [track?.id, keyHeight]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!track) return <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><Text style={{ color: t.fg3, fontSize: 12 }}>{tr("add-track")}</Text></View>;
  const color = trackColor(trackIndex, track.color);
  const ghosts = song.tracks.map((x, i) => ({ id: x.id, notes: x.notes, color: trackColor(i, x.color) })).filter((x) => x.id !== track.id && !hidden.has(x.id));
  const corner = <View style={{ width: keyWidth, backgroundColor: t.bg1, borderRightWidth: 1, borderRightColor: t.border }} />;
  const programs = track.events.filter((e) => e.type === "program");
  return (
    <View ref={mergeRefs(wheel)} style={{ flex: 1, minWidth: 0, backgroundColor: t.rollBg }}>
      <View style={{ flexDirection: "row", height: METRICS.rulerHeight }}>
        {corner}
        <Follower innerRef={rulerRef}><Ruler width={width} ppt={ppt} from={view.from} to={view.to} /></Follower>
      </View>
      {programs.length ? (
        <View style={{ flexDirection: "row", height: 18 }}>
          {corner}
          <Follower innerRef={flagsRef}>
            <View style={{ width, height: 18 }}>
              {programs.map((e) => (
                <Pressable key={e.id} accessibilityLabel="Instrument change" onPress={() => setDialog({ kind: "instrument", trackId: track.id, eventId: e.id })} style={{ position: "absolute", left: e.tick * ppt, height: 16, paddingHorizontal: 4, borderRadius: 4, backgroundColor: t.accentSoft }}>
                  <Text numberOfLines={1} style={{ fontSize: 10, color: t.fg }}>{tr(gmProgramNames[e.value] ?? "", gmProgramNames[e.value])}</Text>
                </Pressable>
              ))}
            </View>
          </Follower>
        </View>
      ) : null}
      <ScrollView ref={vertical} style={{ flex: 1 }} onLayout={(e) => { size.current = e.nativeEvent.layout.height; centre(); }}>
        <View style={{ flexDirection: "row" }}>
          <Keyboard keyHeight={keyHeight} width={keyWidth} track={track} />
          <ScrollView ref={view.ref} horizontal scrollEventThrottle={16} onScroll={view.onScroll} onLayout={(e) => view.onWidth(e.nativeEvent.layout.width)} style={{ flex: 1 }}>
            <View style={{ width, height: (METRICS.maxPitch + 1) * keyHeight }}>
              <GridBackground t={t} song={song} ppt={ppt} keyHeight={keyHeight} step={step} from={Math.max(0, view.from)} to={Math.min(width, view.to)} scale={scale} />
              <NoteGrid track={track} ghosts={ghosts} color={color} ppt={ppt} keyHeight={keyHeight} width={width} from={view.from} to={view.to} />
            </View>
          </ScrollView>
        </View>
      </ScrollView>
      <ControlPane track={track} scrollRef={laneRef} keyWidth={keyWidth} width={width} ppt={ppt} from={view.from} to={view.to} color={color} height={narrow ? 120 : 144} />
    </View>
  );
}
