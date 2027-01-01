/** Panel state that is not part of the song: tools, views, selection, clipboard, devices and recording. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { PPQ, type Note, type Operation, type Song, type SingleOperation, type TempoChange, type Track, type TrackEvent } from "../shared/song";
import { newId } from "../shared/operations";
import { barAt, barLength, nextBarTick, previousBarTick } from "../shared/timing";
import type { Scale } from "../shared/scale";
import { DEFAULT_GRID, gridTicks, snapToGrid, type Grid } from "./geometry";
import { defaultLanguage, translator, type Language, type Translate } from "./i18n";
import { isWeb, isTouch, openMidi, readStored, soundFontStore, writeStored, type MidiHub } from "./platform";
import { DEFAULT_SYNTH, type SynthSettings } from "./audio/synth";
import { parseSoundFont, type SoundFont } from "./audio/sf2";
import type { MusicApi } from "./session";
import type { EditorTokens } from "./theme";

export type ViewName = "roll" | "arrange" | "tempo" | "events" | "falling";
export type Tool = "pencil" | "select" | "hand";
export type LaneTool = "pencil" | "line" | "easeIn" | "easeOut";
export type LaneMode = "velocity" | "pitchBend" | "lyrics" | `cc${number}`;
export type Focus = "notes" | "lane" | "tempo" | "arrange" | "events";
export const DEFAULT_LANES: LaneMode[] = ["velocity", "pitchBend", "cc7", "cc10", "cc11", "cc64", "cc1", "lyrics"];
export interface Range { start: number; end: number; top: number; bottom: number }
export type Dialog =
  | { kind: "transpose" | "velocity" | "humanize" | "settings" | "help" | "lanes" | "file" | "edit" | "scale" | "grid" | "tracks" }
  | { kind: "instrument" | "track" | "channel" | "color"; trackId: string; eventId?: string }
  | { kind: "timeSignature"; tick: number }
  | { kind: "insertTime"; tick: number }
  | { kind: "ruler"; tick: number }
  | { kind: "lyric"; tick: number; eventId?: string }
  | { kind: "value"; title: string; value: number; min: number; max: number; apply(value: number): void };

export interface Preferences {
  language: Language;
  noteLabels: boolean;
  autoScroll: boolean;
  lanes: LaneMode[];
  synth: SynthSettings;
  soundFont: string | null;
  inputs: string[];
  outputs: string[];
  internal: boolean;
  /** Record into the track on the played channel instead of the selected track. */
  multiTrack: boolean;
}
const PREFERENCES_KEY = "amble-music-control";
const defaults = (): Preferences => ({ language: defaultLanguage(), noteLabels: true, autoScroll: true, lanes: DEFAULT_LANES, synth: DEFAULT_SYNTH, soundFont: null, inputs: [], outputs: [], internal: true, multiTrack: false });

type Clip =
  | { kind: "notes"; notes: Note[]; origin: number }
  | { kind: "events"; lane: string; events: TrackEvent[] }
  | { kind: "tempo"; points: TempoChange[] }
  | { kind: "range"; length: number; rows: { row: number; notes: Note[]; events: TrackEvent[] }[] };
// Kept across panels and songs, like a clipboard.
let clipboard: Clip | null = null;

export const laneKey = (e: Pick<TrackEvent, "type" | "controller">): string => (e.type === "controller" ? `cc${e.controller}` : e.type);

export function useEditorState(api: MusicApi) {
  const { song } = api;
  const [preferences, setPreferencesState] = useState<Preferences>(() => readStored(PREFERENCES_KEY, defaults()));
  const setPreferences = useCallback((patch: Partial<Preferences>) => setPreferencesState((p) => { const next = { ...p, ...patch }; writeStored(PREFERENCES_KEY, next); return next; }), []);
  const tr: Translate = useMemo(() => translator(preferences.language), [preferences.language]);

  const [view, setView] = useState<ViewName>("roll");
  const [trackId, setTrackId] = useState<string | null>(song.tracks[0]?.id ?? null);
  const [tool, setTool] = useState<Tool>(isTouch ? "hand" : "pencil");
  const [laneTool, setLaneTool] = useState<LaneTool>("pencil");
  const [lane, setLane] = useState<LaneMode>("velocity");
  const [grid, setGrid] = useState<Grid>(DEFAULT_GRID);
  const [zoomX, setZoomX] = useState(1);
  const [zoomY, setZoomY] = useState(1);
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [events, setEvents] = useState<ReadonlySet<string>>(new Set());
  const [range, setRange] = useState<Range | null>(null);
  const [focus, setFocus] = useState<Focus>("notes");
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [scale, setScale] = useState<{ root: number; name: Scale } | null>(null);
  const [metronome, setMetronome] = useState(false);
  const [loop, setLoop] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** New notes take the length and velocity last set by hand. */
  const draw = useRef<{ length: number | null; velocity: number }>({ length: null, velocity: 100 });
  useEffect(() => { draw.current.length = null; }, [grid]);

  const track: Track | null = song.tracks.find((x) => x.id === trackId) ?? song.tracks[0] ?? null;
  const trackIndex = track ? song.tracks.indexOf(track) : -1;
  useEffect(() => { if (track && track.id !== trackId) setTrackId(track.id); }, [track, trackId]);
  useEffect(() => {
    const prune = (ids: Set<string>) => (s: ReadonlySet<string>) => { const kept = [...s].filter((id) => ids.has(id)); return kept.length === s.size ? s : new Set(kept); };
    setSelected(prune(new Set(track?.notes.map((n) => n.id))));
    setEvents(prune(new Set([...(track?.events.map((e) => e.id) ?? []), ...song.tempos.map((t) => String(t.tick))])));
  }, [track, song.tempos]);

  const snap = useCallback((tick: number, mode: "floor" | "round" = "round", free = false) => snapToGrid(tick, grid, song.timeSignatures, mode, free), [grid, song.timeSignatures]);
  const step = gridTicks(grid);

  // ---------------------------------------------------------- playback
  const player = api.player;
  const cursorRef = useRef(cursor);
  cursorRef.current = api.playTick ?? cursor;
  useEffect(() => player.setOptions({ metronome, loop, internal: preferences.internal }), [player, metronome, loop, preferences.internal]);
  useEffect(() => player.setSynth(preferences.synth), [player, preferences.synth]);
  // Playback that ends by itself leaves the playhead where it reached.
  const lastTick = useRef<number | null>(null);
  useEffect(() => {
    if (api.playTick !== null) lastTick.current = api.playTick;
    else if (lastTick.current !== null) { setCursor(lastTick.current); lastTick.current = null; }
  }, [api.playTick]);

  const recording = useRef<{ open: Map<string, { tick: number; velocity: number }>; notes: Map<string, Omit<Note, "id">[]>; events: Map<string, Omit<TrackEvent, "id">[]> } | null>(null);
  const [isRecording, setRecording] = useState(false);

  const finishRecording = useCallback(() => {
    const rec = recording.current;
    if (!rec) return;
    recording.current = null;
    setRecording(false);
    const end = cursorRef.current;
    for (const [key, on] of rec.open) {
      const [id, pitch] = key.split("/");
      rec.notes.get(id)?.push({ tick: on.tick, duration: Math.max(1, end - on.tick), pitch: Number(pitch), velocity: on.velocity });
    }
    const operations: SingleOperation[] = [];
    for (const [id, notes] of rec.notes) if (notes.length) operations.push({ type: "add_notes", trackId: id, notes: notes.slice(0, 5000) });
    for (const [id, list] of rec.events) if (list.length) operations.push({ type: "add_events", trackId: id, events: list.slice(0, 5000) });
    if (operations.length) api.apply({ type: "batch", operations });
  }, [api]);

  const pause = useCallback(() => {
    const tick = api.stop();
    finishRecording();
    if (tick !== null) { setCursor(tick); lastTick.current = null; }
  }, [api, finishRecording]);
  const playPause = useCallback(() => { if (api.playing) pause(); else api.play(cursorRef.current); }, [api, pause]);
  const stopPlayback = useCallback(() => { api.stop(); finishRecording(); lastTick.current = null; setCursor(0); }, [api, finishRecording]);
  const seek = useCallback((tick: number) => {
    if (recording.current) return;
    const at = Math.max(0, Math.round(tick));
    setCursor(at);
    if (api.playing) api.play(at);
  }, [api]);
  const skip = useCallback((direction: 1 | -1) => seek((direction > 0 ? nextBarTick : previousBarTick)(song.timeSignatures, cursorRef.current)), [seek, song.timeSignatures]);

  // ---------------------------------------------------------- MIDI devices
  /** The track that MIDI input is reaching right now, for its light in the track list. */
  const [activity, setActivity] = useState<string | null>(null);
  useEffect(() => {
    if (!activity) return;
    const timer = setTimeout(() => setActivity(null), 200);
    return () => clearTimeout(timer);
  }, [activity]);
  const [midi, setMidi] = useState<MidiHub | null>(null);
  const [, setDeviceVersion] = useState(0);
  const connectMidi = useCallback(async () => {
    try {
      const hub = await openMidi();
      hub.onChange(() => setDeviceVersion((v) => v + 1));
      setMidi(hub);
      return hub;
    } catch {
      setNotice("MUSIC_EDITOR_MIDI_UNAVAILABLE");
      return null;
    }
  }, []);
  // Devices that were chosen before come back on their own.
  useEffect(() => { if (preferences.inputs.length || preferences.outputs.length) void connectMidi(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    player.setSink(midi && preferences.outputs.length ? (bytes, delay) => { for (const id of preferences.outputs) midi.send(id, bytes, delay); } : null);
  }, [midi, player, preferences.outputs]);

  const live = useRef({ song, track, preferences });
  live.current = { song, track, preferences };
  const held = useRef(new Map<string, () => void>());
  useEffect(() => midi?.onMessage((device, [status, d1, d2]) => {
    const { song, track, preferences } = live.current;
    if (!preferences.inputs.includes(device) || !track) return;
    const kind = status & 0xf0;
    const channel = status & 0x0f;
    const target = preferences.multiTrack ? song.tracks.find((t, i) => (t.isDrums ? 9 : t.channel ?? i) === channel) ?? track : track;
    const key = `${target.id}/${d1}`;
    if (kind === 0x90 && d2 > 0) setActivity(target.id);
    const rec = recording.current;
    const tick = cursorRef.current;
    if (kind === 0x90 && d2 > 0) {
      held.current.get(key)?.();
      held.current.set(key, player.preview(target, d1, d2));
      rec?.open.set(key, { tick, velocity: d2 });
      if (rec && !rec.notes.has(target.id)) rec.notes.set(target.id, []);
    } else if (kind === 0x80 || kind === 0x90) {
      held.current.get(key)?.();
      held.current.delete(key);
      const on = rec?.open.get(key);
      if (rec && on) {
        rec.open.delete(key);
        rec.notes.get(target.id)?.push({ tick: on.tick, duration: Math.max(1, tick - on.tick), pitch: d1, velocity: on.velocity });
      }
    } else if (rec && (kind === 0xb0 || kind === 0xe0)) {
      const list = rec.events.get(target.id) ?? [];
      list.push(kind === 0xb0 ? { tick, type: "controller", controller: d1, value: d2 } : { tick, type: "pitchBend", value: d1 | (d2 << 7) });
      rec.events.set(target.id, list);
    }
  }), [midi, player]);

  const record = useCallback(() => {
    if (recording.current) { pause(); return; }
    recording.current = { open: new Map(), notes: new Map(), events: new Map() };
    setRecording(true);
    if (!api.playing) api.play(cursorRef.current);
  }, [api, pause]);

  // ---------------------------------------------------------- SoundFonts
  const [soundFonts, setSoundFonts] = useState<string[]>([]);
  const fontCache = useRef<SoundFont | null>(null);
  const [font, setFont] = useState<SoundFont | null>(null);
  useEffect(() => { void soundFontStore.names().then(setSoundFonts).catch(() => undefined); }, []);
  useEffect(() => {
    let stale = false;
    const use = (next: SoundFont | null) => { if (stale) return; fontCache.current = next; setFont(next); player.setSoundFont(next); };
    if (!preferences.soundFont) { use(null); return; }
    soundFontStore.get(preferences.soundFont).then((data) => use(data ? parseSoundFont(data) : null)).catch(() => { use(null); setNotice("MUSIC_EDITOR_SOUNDFONT_FAILED"); });
    return () => { stale = true; };
  }, [player, preferences.soundFont]);
  const addSoundFont = useCallback(async (name: string, data: ArrayBuffer) => {
    try {
      parseSoundFont(data);
      await soundFontStore.put(name, data);
      setSoundFonts(await soundFontStore.names());
      setPreferences({ soundFont: name });
    } catch (error) {
      setNotice((error as Error).message.startsWith("MUSIC_EDITOR") ? (error as Error).message : "MUSIC_EDITOR_SOUNDFONT_FAILED");
    }
  }, [setPreferences]);
  const removeSoundFont = useCallback(async (name: string) => {
    await soundFontStore.remove(name);
    setSoundFonts(await soundFontStore.names());
    if (preferences.soundFont === name) setPreferences({ soundFont: null });
  }, [preferences.soundFont, setPreferences]);

  // ---------------------------------------------------------- selection and clipboard
  const clearSelection = useCallback(() => { setSelected(new Set()); setEvents(new Set()); setRange(null); }, []);
  const selectedNotes = track ? track.notes.filter((n) => selected.has(n.id)) : [];
  const laneEvents = track ? track.events.filter((e) => laneKey(e) === lane) : [];
  const rangeTracks = range ? song.tracks.slice(range.top, range.bottom + 1) : [];
  const inRange = (tick: number) => !!range && tick >= range.start && tick < range.end;

  const copy = () => {
    if (focus === "arrange" && range) {
      clipboard = { kind: "range", length: range.end - range.start, rows: rangeTracks.map((t, row) => ({ row, notes: t.notes.filter((n) => inRange(n.tick)).map((n) => ({ ...n, tick: n.tick - range.start })), events: t.events.filter((e) => inRange(e.tick)).map((e) => ({ ...e, tick: e.tick - range.start })) })) };
    } else if (focus === "tempo") {
      const points = song.tempos.filter((t) => events.has(String(t.tick)));
      if (points.length) clipboard = { kind: "tempo", points: points.map((p) => ({ ...p, tick: p.tick - points[0].tick })) };
    } else if (focus === "lane" || focus === "events") {
      const list = (focus === "lane" ? laneEvents : track?.events ?? []).filter((e) => events.has(e.id));
      if (list.length) clipboard = { kind: "events", lane: focus === "lane" ? lane : "*", events: list.map((e) => ({ ...e, tick: e.tick - list[0].tick })) };
      else if (focus === "events" && selectedNotes.length) clipboard = { kind: "notes", origin: 0, notes: selectedNotes.map((n) => ({ ...n, tick: n.tick - selectedNotes[0].tick })) };
    } else if (selectedNotes.length) {
      clipboard = { kind: "notes", origin: 0, notes: selectedNotes.map((n) => ({ ...n, tick: n.tick - selectedNotes[0].tick })) };
    }
  };

  const remove = () => {
    if (focus === "arrange") {
      if (range && rangeTracks.length) api.apply({ type: "delete_range", trackIds: rangeTracks.map((t) => t.id), start: range.start, end: range.end });
    } else if (focus === "tempo") {
      const ticks = song.tempos.filter((t) => events.has(String(t.tick))).map((t) => t.tick);
      if (ticks.length) api.apply({ type: "remove_tempos", ticks });
      setEvents(new Set());
    } else if (track) {
      const operations: SingleOperation[] = [];
      if (focus !== "lane" && selected.size) operations.push({ type: "remove_notes", trackId: track.id, noteIds: [...selected] });
      if ((focus === "lane" || focus === "events") && events.size) operations.push({ type: "remove_events", trackId: track.id, eventIds: [...events] });
      if (operations.length) api.apply(operations.length === 1 ? operations[0] : { type: "batch", operations });
      if (focus === "lane") setEvents(new Set()); else clearSelection();
    }
  };

  const cut = () => { copy(); remove(); };

  /** Pastes at the playhead, or at `at`. */
  const paste = (at = cursorRef.current) => {
    const clip = clipboard;
    if (!clip || !track) return;
    const tick = Math.max(0, Math.round(at));
    if (clip.kind === "notes" && (focus === "notes" || focus === "events" || focus === "lane")) {
      api.apply({ type: "add_notes", trackId: track.id, notes: clip.notes.map(({ id: _id, ...n }) => ({ ...n, id: newId(), tick: tick + n.tick })) });
    } else if (clip.kind === "events" && (focus === "lane" || focus === "events") && (focus === "events" || clip.lane === lane)) {
      api.apply({ type: "add_events", trackId: track.id, events: clip.events.map((e) => ({ ...e, id: newId(), tick: tick + e.tick })) });
    } else if (clip.kind === "tempo" && focus === "tempo") {
      api.apply({ type: "add_tempos", points: clip.points.map((p) => ({ ...p, tick: tick + p.tick })) });
    } else if (clip.kind === "range" && focus === "arrange") {
      const top = range ? range.top : trackIndex;
      const operations: SingleOperation[] = [];
      for (const row of clip.rows) {
        const target = song.tracks[top + row.row];
        if (!target) continue;
        if (row.notes.length) operations.push({ type: "add_notes", trackId: target.id, notes: row.notes.map(({ id: _id, ...n }) => ({ ...n, tick: tick + n.tick })) });
        if (row.events.length) operations.push({ type: "add_events", trackId: target.id, events: row.events.map((e) => ({ ...e, id: newId(), tick: tick + e.tick })) });
      }
      if (operations.length) api.apply({ type: "batch", operations });
    }
  };

  const duplicate = () => {
    if (focus === "arrange") {
      if (!range) return;
      api.apply({ type: "copy_range", trackIds: rangeTracks.map((t) => t.id), start: range.start, end: range.end, toTick: range.end });
      setRange({ ...range, start: range.end, end: range.end + (range.end - range.start) });
    } else if (focus === "tempo") {
      const points = song.tempos.filter((t) => events.has(String(t.tick)));
      if (points.length < 2) return;
      const offset = points[points.length - 1].tick - points[0].tick;
      const next = points.map((p) => ({ ...p, tick: p.tick + offset }));
      api.apply({ type: "add_tempos", points: next });
      setEvents(new Set(next.map((p) => String(p.tick))));
    } else if (focus === "lane" || focus === "events") {
      const list = (track?.events ?? []).filter((e) => events.has(e.id));
      if (!track || !list.length) return;
      // Events go one grid step past the last one; a lone event would otherwise land on itself.
      const offset = focus === "events" ? 0 : list[list.length - 1].tick - list[0].tick + step;
      const next = list.map((e) => ({ ...e, id: newId(), tick: e.tick + offset }));
      api.apply({ type: "add_events", trackId: track.id, events: next });
      setEvents(new Set(next.map((e) => e.id)));
    } else if (track && selectedNotes.length) {
      const start = Math.min(...selectedNotes.map((n) => n.tick));
      const end = Math.max(...selectedNotes.map((n) => n.tick + n.duration));
      const offset = Math.ceil((end - start) / step) * step;
      const next = selectedNotes.map((n) => ({ ...n, id: newId(), tick: n.tick + offset }));
      api.apply({ type: "add_notes", trackId: track.id, notes: next });
      setSelected(new Set(next.map((n) => n.id)));
    }
  };

  const selectAll = () => {
    if (focus === "arrange") {
      const end = Math.max(...song.tracks.flatMap((t) => t.notes.map((n) => n.tick + n.duration)), barLength(song.timeSignatures[0]));
      setRange({ start: 0, end: barAt(song.timeSignatures, end - 1).end, top: 0, bottom: song.tracks.length - 1 });
    } else if (focus === "tempo") setEvents(new Set(song.tempos.map((t) => String(t.tick))));
    else if (focus === "lane") setEvents(new Set(laneEvents.map((e) => e.id)));
    else if (focus === "events") { setEvents(new Set(track?.events.map((e) => e.id))); setSelected(new Set(track?.notes.map((n) => n.id))); }
    else setSelected(new Set(track?.notes.map((n) => n.id)));
  };

  type NoteEdit = { type: "transpose"; semitones: number } | { type: "quantize"; grid: number } | { type: "humanize"; timing: number; duration: number; velocity: number; seed: number } | { type: "set_velocity"; mode: "replace" | "add" | "multiply"; value: number };
  /** Applies a note edit to the selected notes, or to every selected track of a range. */
  const editNotes = (edit: NoteEdit) => {
    if (focus === "arrange" && range) {
      // A drum pitch is a different drum, so transposing a range leaves drum tracks alone.
      const operations = rangeTracks.filter((t) => edit.type !== "transpose" || !t.isDrums).map((t) => ({ ...edit, trackId: t.id, start: range.start, end: range.end }));
      if (operations.length) api.apply({ type: "batch", operations });
    } else if (track && selected.size) {
      api.apply({ ...edit, trackId: track.id, noteIds: [...selected] });
    }
  };
  const canEditNotes = focus === "arrange" ? !!range : selected.size > 0;
  const transpose = (semitones: number) => editNotes({ type: "transpose", semitones });
  const quantize = () => editNotes({ type: "quantize", grid: step });

  const selectNeighbour = (direction: 1 | -1) => {
    if (!track?.notes.length) return;
    const at = track.notes.findIndex((n) => selected.has(n.id));
    const next = track.notes[at < 0 ? (direction > 0 ? 0 : track.notes.length - 1) : Math.max(0, Math.min(track.notes.length - 1, at + direction))];
    setSelected(new Set([next.id]));
  };

  const selectTrack = useCallback((id: string) => { setTrackId(id); setSelected(new Set()); setEvents(new Set()); }, []);
  const toggleGhost = useCallback((id: string, all: boolean) => setHidden((h) => {
    if (all) return h.size * 2 <= song.tracks.length ? new Set(song.tracks.map((t) => t.id)) : new Set();
    const next = new Set(h);
    if (!next.delete(id)) next.add(id);
    return next;
  }), [song.tracks]);
  const apply = useCallback((op: Operation) => api.apply(op), [api]);

  return {
    api, apply, song, tr, preferences, setPreferences,
    view, setView, track, trackIndex, selectTrack, tool, setTool, laneTool, setLaneTool, lane, setLane,
    grid, setGrid, step, snap, zoomX, setZoomX, zoomY, setZoomY, cursor, seek, setCursor,
    selected, setSelected, events, setEvents, range, setRange, focus, setFocus, clearSelection,
    hidden, toggleGhost, scale, setScale, metronome, setMetronome, loop, setLoop, dialog, setDialog, notice, setNotice, draw,
    playPause, pause, stopPlayback, skip, record, isRecording, activity,
    midi, connectMidi, soundFonts, font, addSoundFont, removeSoundFont,
    copy, cut, paste, remove, duplicate, selectAll, transpose, quantize, editNotes, canEditNotes, selectNeighbour,
    canPaste: () => clipboard !== null,
    web: isWeb,
    beat: PPQ,
  };
}

export type Editor = ReturnType<typeof useEditorState> & { t: EditorTokens; narrow: boolean };
export const EditorContext = createContext<Editor | null>(null);
export function useEditor(): Editor {
  const value = useContext(EditorContext);
  if (!value) throw new Error("MUSIC_EDITOR_CONTEXT");
  return value;
}
