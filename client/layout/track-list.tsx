import { Text, View } from "react-native";
import { MAX_TRACKS, type Track } from "../../shared/song";
import type { MusicApi } from "../session";
import { LAYOUT, trackColor, type EditorTokens } from "../theme";
import { Btn, Field, Slider } from "../ui";

const GM_FAMILIES = ["Piano", "Chromatic", "Organ", "Guitar", "Bass", "Strings", "Ensemble", "Brass", "Reed", "Pipe", "Lead", "Pad", "FX", "Ethnic", "Percussive", "Sound FX"];
export const instrumentName = (track: Track) => (track.isDrums ? "Drums" : `${GM_FAMILIES[Math.floor(track.program / 8)]} ${(track.program % 8) + 1}`);

export function TrackList({ t, api, selectedId, onSelect }: { t: EditorTokens; api: MusicApi; selectedId: string | null; onSelect(id: string): void }) {
  const { tracks } = api.song;
  return (
    <View style={{ width: LAYOUT.trackListWidth, backgroundColor: t.bg1, borderRightWidth: 1, borderRightColor: t.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8, height: 32, borderBottomWidth: 1, borderBottomColor: t.border, gap: 4 }}>
        <Text style={{ flex: 1, fontSize: 11, fontWeight: "600", color: t.fg3 }}>Tracks</Text>
        <Btn t={t} label="+ Track" width={58} disabled={tracks.length >= MAX_TRACKS} onPress={() => api.apply({ type: "add_track" })} />
        <Btn t={t} label="+ Drums" width={58} disabled={tracks.length >= MAX_TRACKS} onPress={() => api.apply({ type: "add_track", name: "Drums", isDrums: true })} />
      </View>
      {tracks.map((track, index) => {
        const selected = track.id === selectedId;
        const color = trackColor(index, track.color);
        return (
          <View key={track.id} onStartShouldSetResponderCapture={() => { if (!selected) onSelect(track.id); return false; }} style={{ padding: 8, gap: 6, borderBottomWidth: 1, borderBottomColor: t.border, backgroundColor: selected ? t.accentSoft : "transparent", borderLeftWidth: 3, borderLeftColor: color }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Field t={t} value={track.name} width={96} onCommit={(name) => name.trim() && api.apply({ type: "set_track", trackId: track.id, name: name.trim().slice(0, 80) })} />
              <Btn t={t} label="M" active={track.mute} title="Mute" onPress={() => api.apply({ type: "set_track", trackId: track.id, mute: !track.mute })} />
              <Btn t={t} label="S" active={track.solo} title="Solo" onPress={() => api.apply({ type: "set_track", trackId: track.id, solo: !track.solo })} />
              <Btn t={t} label="x" title="Remove track" onPress={() => api.apply({ type: "remove_track", trackId: track.id })} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Btn t={t} label="<" title="Previous instrument" disabled={track.isDrums} onPress={() => api.apply({ type: "set_track", trackId: track.id, program: (track.program + 127) % 128 })} />
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 11, textAlign: "center", color: t.fg2 }}>{instrumentName(track)}</Text>
              <Btn t={t} label=">" title="Next instrument" disabled={track.isDrums} onPress={() => api.apply({ type: "set_track", trackId: track.id, program: (track.program + 1) % 128 })} />
            </View>
            <Slider t={t} label="Vol" color={color} value={track.volume} onChange={(volume) => api.apply({ type: "set_track", trackId: track.id, volume })} />
            <Slider t={t} label="Pan" color={color} value={track.pan} onChange={(pan) => api.apply({ type: "set_track", trackId: track.id, pan })} />
          </View>
        );
      })}
    </View>
  );
}
