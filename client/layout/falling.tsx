/** Notes falling on to a keyboard, for playing along. Dragging the notes moves the playback position. */
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { useEditor } from "../editor";
import { isBlackKey, pitchName } from "../geometry";
import { trackColor } from "../theme";
import { Bar, Btn } from "../ui";

const LOW = 21, HIGH = 108, KEYS_HEIGHT = 56;
const WHITE = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter((p) => !isBlackKey(p));

export function FallingNotes() {
  const { t, tr, song, api, cursor, zoomY, seek, pause } = useEditor();
  const drag = useRef({ y: 0, tick: 0 });
  const [size, setSize] = useState({ width: 600, height: 400 });
  const [only, setOnly] = useState<string | null>(null);
  const white = size.width / WHITE.length;
  const key = (pitch: number) => {
    const below = WHITE.filter((p) => p < pitch).length;
    return isBlackKey(pitch) ? { x: below * white - white * 0.3, width: white * 0.6 } : { x: below * white, width: white };
  };
  const now = api.playTick ?? cursor;
  const fall = Math.max(40, size.height - KEYS_HEIGHT);
  const ppt = 0.12 * zoomY;
  const ahead = fall / ppt;
  const tracks = song.tracks.map((x, i) => ({ ...x, color: trackColor(i, x.color) })).filter((x) => (only ? x.id === only : true) && !x.isDrums);
  const sounding = new Map<number, string>();
  for (const x of tracks) for (const n of x.notes) if (n.tick <= now && n.tick + n.duration > now) sounding.set(n.pitch, x.color);
  return (
    <View style={{ flex: 1, backgroundColor: t.rollBg }}>
      <Bar t={t}>
        <Btn t={t} label={tr("all-tracks")} active={only === null} onPress={() => setOnly(null)} />
        {song.tracks.filter((x) => !x.isDrums).map((x) => <Btn key={x.id} t={t} label={x.name} active={only === x.id} onPress={() => setOnly(x.id)} />)}
      </Bar>
      <View style={{ flex: 1, overflow: "hidden" }} onLayout={(e) => setSize(e.nativeEvent.layout)}>
        <View
          accessibilityLabel="Falling notes"
          onStartShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => { drag.current = { y: e.nativeEvent.pageY, tick: now }; if (api.playing) pause(); }}
          onResponderMove={(e) => seek(drag.current.tick + (e.nativeEvent.pageY - drag.current.y) / ppt)}
          style={{ position: "absolute", left: 0, right: 0, top: 0, height: fall, overflow: "hidden", cursor: "pointer" }}
        >
          {tracks.flatMap((x) => x.notes.filter((n) => n.pitch >= LOW && n.pitch <= HIGH && n.tick + n.duration > now && n.tick < now + ahead).map((n) => {
            const k = key(n.pitch);
            return <View key={`${x.id}${n.id}`} pointerEvents="none" style={{ position: "absolute", left: k.x + 1, width: Math.max(2, k.width - 2), bottom: (n.tick - now) * ppt, height: Math.max(3, n.duration * ppt - 1), borderRadius: 3, backgroundColor: x.color }} />;
          }))}
        </View>
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: KEYS_HEIGHT }}>
          {WHITE.map((p) => (
            <View key={p} style={{ position: "absolute", left: key(p).x, width: white, top: 0, bottom: 0, borderRightWidth: 1, borderColor: t.border, backgroundColor: sounding.get(p) ?? t.whiteKey, justifyContent: "flex-end", alignItems: "center" }}>
              {p % 12 === 0 && white > 14 ? <Text style={{ fontSize: 8, color: t.keyInk }}>{pitchName(p)}</Text> : null}
            </View>
          ))}
          {Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter(isBlackKey).map((p) => (
            <View key={p} style={{ position: "absolute", left: key(p).x, width: key(p).width, top: 0, height: KEYS_HEIGHT * 0.62, backgroundColor: sounding.get(p) ?? t.blackKey }} />
          ))}
        </View>
      </View>
    </View>
  );
}
