/** The selected track's events as numbers. */
import { FlatList, Pressable, Text, View } from "react-native";
import { newId } from "../../shared/operations";
import type { Note, Track, TrackEvent } from "../../shared/song";
import { useEditor } from "../editor";
import { pitchName } from "../geometry";
import { modifiers } from "../platform";
import { Bar, Btn, Divider, Field } from "../ui";
import { controllerName } from "./control-pane";

type Row = { id: string; tick: number; note: Note } | { id: string; tick: number; event: TrackEvent };

/** Reads `60` or `C#4`. */
export function parsePitch(text: string): number | null {
  const named = /^\s*([a-g])(#|b)?(-?\d)\s*$/i.exec(text);
  if (named) {
    const base = [9, 11, 0, 2, 4, 5, 7]["abcdefg".indexOf(named[1].toLowerCase())];
    const pitch = (Number(named[3]) + 1) * 12 + base + (named[2] === "#" ? 1 : named[2] ? -1 : 0);
    return pitch >= 0 && pitch <= 127 ? pitch : null;
  }
  const value = Number(text);
  return text.trim() && Number.isFinite(value) ? Math.max(0, Math.min(127, Math.round(value))) : null;
}

export function EventList({ track }: { track: Track }) {
  const editor = useEditor();
  const { t, tr, apply, events, setEvents, selected, setSelected, setFocus, cursor, narrow } = editor;
  // While notes are selected the list shows only those.
  const rows: Row[] = [
    ...track.notes.filter((n) => !selected.size || selected.has(n.id)).map((note) => ({ id: note.id, tick: note.tick, note })),
    ...(selected.size ? [] : track.events.map((event) => ({ id: event.id, tick: event.tick, event }))),
  ].sort((a, b) => a.tick - b.tick);
  const picked = (id: string) => events.has(id);
  const pick = (id: string) => {
    setFocus("events");
    const next = new Set(modifiers.shift || modifiers.mod ? events : []);
    if (!next.delete(id) || !(modifiers.shift || modifiers.mod)) next.add(id);
    setEvents(next);
  };
  const number = (text: string, min: number, max: number) => (text.trim() && Number.isFinite(Number(text)) ? Math.max(min, Math.min(max, Math.round(Number(text)))) : null);
  const noteIds = () => rows.filter((r) => "note" in r && picked(r.id)).map((r) => r.id);

  /** The list treats picked note rows as selected notes, so the shared actions work on them. */
  const act = (action: () => void) => () => { setFocus("events"); action(); };
  const removeRows = () => {
    const notes = noteIds(), others = track.events.filter((e) => picked(e.id)).map((e) => e.id);
    const operations = [
      ...(notes.length ? [{ type: "remove_notes" as const, trackId: track.id, noteIds: notes }] : []),
      ...(others.length ? [{ type: "remove_events" as const, trackId: track.id, eventIds: others }] : []),
    ];
    if (operations.length) apply({ type: "batch", operations });
    setEvents(new Set());
  };
  const duplicateRows = () => {
    const notes = track.notes.filter((n) => picked(n.id)).map((n) => ({ ...n, id: newId() }));
    if (notes.length) apply({ type: "add_notes", trackId: track.id, notes });
  };
  const copyRows = () => {
    const notes = noteIds();
    if (notes.length) { setSelected(new Set(notes)); setFocus("events"); }
    editor.copy();
  };
  const add = (type: TrackEvent["type"] | "note") => {
    const tick = rows.find((r) => picked(r.id))?.tick ?? cursor;
    setSelected(new Set());
    if (type === "note") apply({ type: "add_notes", trackId: track.id, notes: [{ tick, duration: editor.step, pitch: 60 }] });
    else apply({ type: "add_events", trackId: track.id, events: [{ tick, type, value: type === "pitchBend" ? 8192 : type === "program" ? track.program : 0, ...(type === "controller" ? { controller: 1 } : {}), ...(type === "lyric" ? { text: "la" } : {}) }] });
  };

  const widths = narrow ? [64, 74, 52, 52, 56] : [80, 120, 70, 70, 80];
  const cell = (i: number, label: string, value: string, commit?: (text: string) => void) => (
    <View style={{ width: widths[i] }}>
      {commit ? <Field t={t} value={value} width={widths[i] - 4} label={label} onCommit={commit} /> : <Text numberOfLines={1} style={{ fontSize: 12, color: t.fg2, paddingHorizontal: 6 }}>{value}</Text>}
    </View>
  );
  const updateNote = (note: Note, patch: Partial<Note>) => apply({ type: "update_notes", trackId: track.id, notes: [{ id: note.id, ...patch }] });
  const updateEvent = (event: TrackEvent, patch: Partial<TrackEvent>) => apply({ type: "update_events", trackId: track.id, events: [{ id: event.id, ...patch }] });

  return (
    <View style={{ flex: 1, backgroundColor: t.rollBg }}>
      <Bar t={t}>
        <Btn t={t} label="+ Note" onPress={() => add("note")} />
        <Btn t={t} label="+ CC" onPress={() => add("controller")} />
        <Btn t={t} label="+ Bend" onPress={() => add("pitchBend")} />
        <Btn t={t} label="+ Program" onPress={() => add("program")} />
        <Btn t={t} label="+ Lyric" onPress={() => add("lyric")} />
        <Divider t={t} />
        <Btn t={t} label={tr("cut")} disabled={!events.size} onPress={act(() => { copyRows(); removeRows(); })} />
        <Btn t={t} label={tr("copy")} disabled={!events.size} onPress={act(copyRows)} />
        <Btn t={t} label={tr("paste")} disabled={!editor.canPaste()} onPress={act(() => editor.paste(rows.find((r) => picked(r.id))?.tick ?? cursor))} />
        <Btn t={t} label={tr("duplicate")} disabled={!events.size} onPress={act(() => { if (noteIds().length) duplicateRows(); else editor.duplicate(); })} />
        <Btn t={t} label={tr("delete")} disabled={!events.size} onPress={act(removeRows)} />
        {selected.size ? <Btn t={t} label="Show all" onPress={() => setSelected(new Set())} /> : null}
      </Bar>
      <View style={{ flexDirection: "row", paddingHorizontal: 8, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: t.border }}>
        <View style={{ width: 20 }} />
        {["Tick", "Kind", "Number", "Length", "Value"].map((head, i) => <Text key={head} style={{ width: widths[i], fontSize: 11, fontWeight: "600", color: t.fg3, paddingHorizontal: 6 }}>{head}</Text>)}
      </View>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8, height: 30, backgroundColor: picked(item.id) ? t.accentSoft : "transparent" }}>
            <Pressable accessibilityLabel="Select row" onPress={() => pick(item.id)} style={{ width: 20, height: 26, justifyContent: "center" }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: t.fg3, backgroundColor: picked(item.id) ? t.accent : "transparent" }} />
            </Pressable>
            {"note" in item ? (
              <>
                {cell(0, "Tick", String(item.note.tick), (v) => { const n = number(v, 0, 1_000_000); if (n !== null) updateNote(item.note, { tick: n }); })}
                {cell(1, "Kind", "Note")}
                {cell(2, "Number", pitchName(item.note.pitch), (v) => { const n = parsePitch(v); if (n !== null) updateNote(item.note, { pitch: n }); })}
                {cell(3, "Length", String(item.note.duration), (v) => { const n = number(v, 1, 1_000_000); if (n !== null) updateNote(item.note, { duration: n }); })}
                {cell(4, "Value", String(item.note.velocity), (v) => { const n = number(v, 1, 127); if (n !== null) updateNote(item.note, { velocity: n }); })}
              </>
            ) : (
              <>
                {cell(0, "Tick", String(item.event.tick), (v) => { const n = number(v, 0, 1_000_000); if (n !== null) updateEvent(item.event, { tick: n }); })}
                {cell(1, "Kind", item.event.type === "controller" ? controllerName(item.event.controller ?? 0) : item.event.type === "pitchBend" ? "Pitch Bend" : item.event.type === "program" ? "Program" : "Lyric")}
                {item.event.type === "controller" ? cell(2, "Number", String(item.event.controller), (v) => { const n = number(v, 0, 127); if (n !== null) updateEvent(item.event, { controller: n }); }) : cell(2, "Number", "")}
                {cell(3, "Length", "")}
                {item.event.type === "lyric"
                  ? cell(4, "Value", item.event.text ?? "", (v) => updateEvent(item.event, { text: v.slice(0, 200) }))
                  : cell(4, "Value", String(item.event.value), (v) => { const n = number(v, 0, item.event.type === "pitchBend" ? 16383 : 127); if (n !== null) updateEvent(item.event, { value: n }); })}
              </>
            )}
          </View>
        )}
        ListEmptyComponent={<Text style={{ padding: 12, fontSize: 12, color: t.fg3 }}>No events</Text>}
      />
    </View>
  );
}
