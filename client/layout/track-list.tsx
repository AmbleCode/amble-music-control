import { Pressable, ScrollView, Text, View } from "react-native";
import { drumKitNames, gmProgramNames } from "../../shared/gm";
import { MAX_TRACKS, type Track } from "../../shared/song";
import { programAt, valueAt } from "../audio/schedule";
import { useEditor } from "../editor";
import { modifiers } from "../platform";
import { LAYOUT, trackColor } from "../theme";
import { Btn, Field, Slider } from "../ui";

export function TrackList({ onPicked }: { onPicked?(): void }) {
  const { t, tr, song, apply, track: current, selectTrack, setDialog, hidden, toggleGhost, cursor, api, activity } = useEditor();
  const anySolo = song.tracks.some((x) => x.solo);
  const at = api.playTick ?? cursor;
  const name = (track: Track) => {
    const program = programAt(track, at);
    const label = track.isDrums ? (drumKitNames[program] ?? "Drums") : (gmProgramNames[program] ?? String(program));
    return tr(label, label);
  };
  /** Moves the value in effect at the playhead: a later change when there is one, else the track's own. */
  const setLevel = (track: Track, controller: 7 | 10, key: "volume" | "pan", value: number) => {
    const change = [...track.events].reverse().find((e) => e.type === "controller" && e.controller === controller && e.tick <= at);
    apply(change ? { type: "update_events", trackId: track.id, events: [{ id: change.id, value }] } : { type: "set_track", trackId: track.id, [key]: value });
  };
  return (
    <View style={{ width: LAYOUT.trackListWidth, flex: onPicked ? 1 : undefined, backgroundColor: t.bg1, borderRightWidth: 1, borderRightColor: t.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8, height: 32, borderBottomWidth: 1, borderBottomColor: t.border, gap: 4 }}>
        <Text style={{ flex: 1, fontSize: 11, fontWeight: "600", color: t.fg3 }}>{tr("track")}</Text>
        <Btn t={t} label="+ Track" width={58} disabled={song.tracks.length >= MAX_TRACKS} onPress={() => apply({ type: "add_track" })} />
        <Btn t={t} label="+ Drums" width={58} disabled={song.tracks.length >= MAX_TRACKS} onPress={() => apply({ type: "add_track", name: "Drums", isDrums: true })} />
      </View>
      <ScrollView>
        {song.tracks.map((track, index) => {
          const selected = track.id === current?.id;
          const color = trackColor(index, track.color);
          const silenced = anySolo ? !track.solo : track.mute;
          return (
            <View key={track.id} onStartShouldSetResponderCapture={() => { if (!selected) selectTrack(track.id); return false; }} style={{ padding: 8, gap: 6, borderBottomWidth: 1, borderBottomColor: t.border, backgroundColor: selected ? t.accentSoft : "transparent", borderLeftWidth: 3, borderLeftColor: color }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                <Field t={t} value={track.name} width={74} label="Track name" onCommit={(value) => value.trim() && apply({ type: "set_track", trackId: track.id, name: value.trim().slice(0, 80) })} />
                <Btn t={t} label="M" title={`Mute ${track.name}`} active={silenced} disabled={anySolo} onPress={() => apply({ type: "set_track", trackId: track.id, mute: !track.mute })} />
                <Btn t={t} label="S" title={`Solo ${track.name}`} active={track.solo} onPress={() => apply({ type: "set_track", trackId: track.id, solo: !track.solo })} />
                <Btn t={t} label="▤" title={`Show notes of ${track.name}`} active={!selected && !hidden.has(track.id)} onPress={() => toggleGhost(track.id, modifiers.alt)} />
                <Btn t={t} label="⋯" title={`${track.name} options`} onPress={() => setDialog({ kind: "track", trackId: track.id })} />
              </View>
              <Pressable accessibilityLabel={`Instrument of ${track.name}`} onPress={() => { setDialog({ kind: "instrument", trackId: track.id }); onPicked?.(); }} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 11, color: t.fg2 }}>{name(track)}</Text>
                {activity === track.id ? <View accessibilityLabel={`MIDI input on ${track.name}`} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} /> : null}
                <Text style={{ fontSize: 10, color: t.fg3 }}>CH {track.isDrums ? 10 : track.channel === undefined ? "–" : track.channel + 1}</Text>
              </Pressable>
              <Slider t={t} label="Vol" color={color} value={valueAt(track, "controller", 7, at, track.volume)} reset={100} onChange={(v) => setLevel(track, 7, "volume", v)} />
              <Slider t={t} label="Pan" color={color} value={valueAt(track, "controller", 10, at, track.pan)} reset={64} onChange={(v) => setLevel(track, 10, "pan", v)} />
              {onPicked ? <Btn t={t} label="Edit this track" onPress={() => { selectTrack(track.id); onPicked(); }} /> : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}
