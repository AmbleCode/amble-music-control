import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { drumKitNames, drumKitProgramNumbers, gmProgramNames } from "../../shared/gm";
import { newId } from "../../shared/operations";
import { Scale } from "../../shared/scale";
import { MAX_TRACKS, type SingleOperation, type Track } from "../../shared/song";
import { barAt, barLength, beatLength } from "../../shared/timing";
import { programAt, valueAt } from "../audio/schedule";
import { DEFAULT_LANES, useEditor, type LaneMode } from "../editor";
import type { Files } from "../files";
import { gridTicks, pitchName } from "../geometry";
import { LANGUAGES } from "../i18n";
import { pickFile } from "../platform";
import { PICKABLE_COLORS, trackColor } from "../theme";
import { Btn, Check, Field, Menu, Sheet, Slider, type MenuItem } from "../ui";
import { controllerName } from "./control-pane";

const CATEGORIES = ["Piano", "Chromatic Percussion", "Organ", "Guitar", "Bass", "Strings", "Ensemble", "Brass", "Reed", "Pipe", "Synth Lead", "Synth Pad", "Synth Effects", "Ethnic", "Percussive", "Sound Effects"];
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const Row = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>{children}</View>;

function Heading({ children }: { children: ReactNode }) {
  const { t } = useEditor();
  return <Text style={{ fontSize: 11, fontWeight: "700", color: t.fg3, marginTop: 4 }}>{children}</Text>;
}
function Labelled({ label, children }: { label: string; children: ReactNode }) {
  const { t } = useEditor();
  return <Row><Text style={{ width: 120, fontSize: 12, color: t.fg2 }}>{label}</Text>{children}</Row>;
}

function InstrumentDialog({ track, eventId }: { track: Track; eventId?: string }) {
  const { t, tr, apply, setDialog, cursor, api } = useEditor();
  const change = track.events.find((e) => e.id === eventId);
  const initial = change?.value ?? programAt(track, cursor);
  const [program, setProgram] = useState(initial);
  const [drums, setDrums] = useState(track.isDrums);
  const at = change?.tick ?? 0;
  const bankAt = (controller: 0 | 32) => valueAt(track, "controller", controller, change?.tick ?? cursor, 0);
  const [banks, setBanks] = useState(() => [String(bankAt(0)), String(bankAt(32))]);
  /** Bank select changes to go with the instrument, at `tick`. */
  const bankOperations = (tick: number): SingleOperation[] => ([0, 32] as const).flatMap((controller, i): SingleOperation[] => {
    const value = Math.max(0, Math.min(127, Math.round(Number(banks[i])) || 0));
    if (value === bankAt(controller)) return [];
    const old = track.events.find((e) => e.type === "controller" && e.controller === controller && e.tick === tick);
    return [old ? { type: "update_events", trackId: track.id, events: [{ id: old.id, value }] } : { type: "add_events", trackId: track.id, events: [{ id: newId(), tick, type: "controller", controller, value }] }];
  });
  const category = Math.floor(program / 8);
  const name = (n: number) => (drums ? tr(drumKitNames[n] ?? "", drumKitNames[n] ?? `Kit ${n}`) : tr(gmProgramNames[n] ?? "", gmProgramNames[n]));
  const pick = (n: number) => {
    setProgram(n);
    if (!api.playing) { const release = api.player.preview({ ...track, program: n, isDrums: drums }, drums ? 38 : 64); setTimeout(release, 300); }
  };
  const close = () => setDialog(null);
  const commit = () => {
    const laterChange = [...track.events].reverse().find((e) => e.type === "program" && e.tick <= cursor);
    const target = change ?? laterChange;
    const operations: SingleOperation[] = [];
    if (drums !== track.isDrums) operations.push({ type: "set_track", trackId: track.id, isDrums: drums });
    if (target) operations.push({ type: "update_events", trackId: track.id, events: [{ id: target.id, value: program }] });
    else operations.push({ type: "set_track", trackId: track.id, program });
    if (!drums) operations.push(...bankOperations(target?.tick ?? at));
    apply({ type: "batch", operations });
    close();
  };
  const Item = ({ label, active, onPress }: { label: string; active: boolean; onPress(): void }) => (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={{ paddingHorizontal: 6, minHeight: 26, justifyContent: "center", borderRadius: 4, backgroundColor: active ? t.accent : "transparent" }}>
      <Text numberOfLines={1} style={{ fontSize: 12, color: active ? t.accentFg : t.fg }}>{label}</Text>
    </Pressable>
  );
  return (
    <Sheet t={t} title={tr("select-instrument")} onClose={close} width={460}>
      <View style={{ flexDirection: "row", gap: 8, height: 260 }}>
        {drums ? null : (
          <ScrollView style={{ flex: 1 }}>{CATEGORIES.map((label, i) => <Item key={label} label={tr(label, label)} active={i === category} onPress={() => pick(i * 8)} />)}</ScrollView>
        )}
        <ScrollView style={{ flex: 1 }}>
          {(drums ? drumKitProgramNumbers : range(8).map((i) => category * 8 + i)).map((n) => <Item key={n} label={name(n)} active={n === program} onPress={() => pick(n)} />)}
        </ScrollView>
      </View>
      {drums ? null : (
        <Labelled label="Bank (MSB / LSB)">
          {(["Bank MSB", "Bank LSB"] as const).map((label, i) => <Field key={label} t={t} value={banks[i]} width={56} align="center" label={label} onCommit={(value) => setBanks((b) => b.map((x, n) => (n === i ? value : x)))} />)}
        </Labelled>
      )}
      <Check t={t} label={tr("rhythm-track")} value={drums} onChange={(value) => { setDrums(value); setProgram(value ? 0 : initial); }} />
      <Row>
        <View style={{ flex: 1 }} />
        {change ? <Btn t={t} label={tr("delete")} onPress={() => { apply({ type: "remove_events", trackId: track.id, eventIds: [change.id] }); close(); }} /> : (
          <Btn t={t} label={tr("insert")} title="Change instrument from the playhead" disabled={drums !== track.isDrums} onPress={() => { apply({ type: "batch", operations: [...(drums ? [] : bankOperations(cursor)), { type: "add_events", trackId: track.id, events: [{ id: newId(), tick: cursor, type: "program", value: program }] }] }); close(); }} />
        )}
        <Btn t={t} label={tr("cancel")} onPress={close} />
        <Btn t={t} label={tr("ok")} active onPress={commit} />
      </Row>
    </Sheet>
  );
}

function TransposeDialog() {
  const { t, tr, setDialog, transpose } = useEditor();
  const [value, setValue] = useState("0");
  const semitones = Math.round(Number(value)) || 0;
  const submit = (text: string) => { const n = Math.round(Number(text)) || 0; if (n) transpose(n); setDialog(null); };
  return (
    <Sheet t={t} title={tr("transpose")} onClose={() => setDialog(null)}>
      <Field t={t} value={value} width="100%" label="Semitones" autoFocus onCommit={setValue} onDone={submit} />
      <Row>
        {[-12, -1, 1, 12].map((step) => <Btn key={step} t={t} label={step > 0 ? `+${step}` : String(step)} onPress={() => setValue(String(semitones + step))} />)}
        <View style={{ flex: 1 }} />
        <Btn t={t} label={tr("close")} onPress={() => setDialog(null)} />
        <Btn t={t} label={tr("ok")} active onPress={() => submit(value)} />
      </Row>
    </Sheet>
  );
}

function VelocityDialog() {
  const { t, tr, setDialog, editNotes, draw } = useEditor();
  const [mode, setMode] = useState<"replace" | "add" | "multiply">("replace");
  const [value, setValue] = useState(String(draw.current.velocity));
  const submit = (text: string) => {
    const n = Number(text);
    if (text.trim() && Number.isFinite(n)) editNotes({ type: "set_velocity", mode, value: Math.max(-127, Math.min(127, n)) });
    setDialog(null);
  };
  return (
    <Sheet t={t} title={tr("velocity", "Velocity")} onClose={() => setDialog(null)}>
      <Row>{(["replace", "add", "multiply"] as const).map((m) => <Btn key={m} t={t} label={tr(m, m[0].toUpperCase() + m.slice(1))} active={mode === m} onPress={() => setMode(m)} />)}</Row>
      <Field t={t} value={value} width="100%" label="Velocity" autoFocus onCommit={setValue} onDone={submit} />
      <Row>
        <View style={{ flex: 1 }} />
        <Btn t={t} label={tr("cancel")} onPress={() => setDialog(null)} />
        <Btn t={t} label={tr("ok")} active onPress={() => submit(value)} />
      </Row>
    </Sheet>
  );
}

// Signal offers the numbers applied last.
let lastHumanize = { timing: 10, duration: 10, velocity: 10 };
function HumanizeDialog() {
  const { t, tr, setDialog, editNotes } = useEditor();
  const [values, setValues] = useState(lastHumanize);
  const field = (key: keyof typeof values, label: string, max: number) => (
    <Labelled label={label}><Field t={t} value={String(values[key])} width={80} label={label} onCommit={(v) => setValues((x) => ({ ...x, [key]: Math.max(0, Math.min(max, Math.round(Number(v)) || 0)) }))} /></Labelled>
  );
  return (
    <Sheet t={t} title={tr("humanize")} onClose={() => setDialog(null)}>
      {field("timing", tr("humanize-timing"), 1920)}
      {field("duration", tr("humanize-duration"), 1920)}
      {field("velocity", tr("velocity", "Velocity"), 127)}
      <Row>
        <View style={{ flex: 1 }} />
        <Btn t={t} label={tr("cancel")} onPress={() => setDialog(null)} />
        <Btn t={t} label={tr("ok")} active onPress={() => { lastHumanize = values; editNotes({ type: "humanize", ...values, seed: Date.now() % 2147483647 }); setDialog(null); }} />
      </Row>
    </Sheet>
  );
}

function SettingsDialog() {
  const editor = useEditor();
  const { t, tr, setDialog, preferences, setPreferences, midi, connectMidi, soundFonts, addSoundFont, removeSoundFont, web } = editor;
  const synth = (patch: Partial<typeof preferences.synth>) => setPreferences({ synth: { ...preferences.synth, ...patch } });
  const toggle = (key: "inputs" | "outputs", id: string) => setPreferences({ [key]: preferences[key].includes(id) ? preferences[key].filter((x) => x !== id) : [...preferences[key], id] });
  return (
    <Sheet t={t} title={tr("settings")} onClose={() => setDialog(null)} width={420}>
      <Heading>{tr("language")}</Heading>
      <Row>{LANGUAGES.map(([code, label]) => <Btn key={code} t={t} label={label} active={preferences.language === code} onPress={() => setPreferences({ language: code })} />)}</Row>
      <Check t={t} label={tr("show-note-labels", "Show Note Labels")} value={preferences.noteLabels} onChange={(noteLabels) => setPreferences({ noteLabels })} />
      {web ? (
        <>
          <Heading>{tr("midi-settings")}</Heading>
          {!midi ? <Btn t={t} label="Connect MIDI devices" onPress={() => void connectMidi()} /> : (
            <>
              <Text style={{ fontSize: 12, color: t.fg2 }}>{tr("inputs")}</Text>
              {midi.inputs.length ? midi.inputs.map((d) => <Check key={d.id} t={t} label={d.name} value={preferences.inputs.includes(d.id)} onChange={() => toggle("inputs", d.id)} />) : <Text style={{ fontSize: 11, color: t.fg3 }}>{tr("no-inputs")}</Text>}
              <Text style={{ fontSize: 12, color: t.fg2 }}>{tr("outputs")}</Text>
              <Check t={t} label="Built-in synthesizer" value={preferences.internal} onChange={(internal) => setPreferences({ internal })} />
              {midi.outputs.map((d) => <Check key={d.id} t={t} label={d.name} value={preferences.outputs.includes(d.id)} onChange={() => toggle("outputs", d.id)} />)}
              <Labelled label={tr("midi-routing")}>
                <Btn t={t} label={tr("midi-routing-selected-track")} active={!preferences.multiTrack} onPress={() => setPreferences({ multiTrack: false })} />
                <Btn t={t} label={tr("midi-routing-channel")} active={preferences.multiTrack} onPress={() => setPreferences({ multiTrack: true })} />
              </Labelled>
              {midi.canBluetooth ? <Btn t={t} label={tr("connect-bluetooth-midi")} onPress={() => void midi.connectBluetooth().catch(() => editor.setNotice("MUSIC_EDITOR_BLUETOOTH_FAILED"))} /> : null}
            </>
          )}
          <Heading>SoundFont</Heading>
          <Check t={t} label="Built-in synthesizer voices" value={preferences.soundFont === null} onChange={() => setPreferences({ soundFont: null })} />
          {soundFonts.map((name) => (
            <Row key={name}>
              <View style={{ flex: 1 }}><Check t={t} label={name} value={preferences.soundFont === name} onChange={() => setPreferences({ soundFont: name })} /></View>
              <Btn t={t} label="✕" title={`Remove ${name}`} onPress={() => void removeSoundFont(name)} />
            </Row>
          ))}
          <Btn t={t} label="Add SoundFont (.sf2)" onPress={() => void pickFile([".sf2"]).then((file) => file && addSoundFont(file.name, file.data))} />
        </>
      ) : null}
      <Heading>{tr("effects")}</Heading>
      {([["master", tr("master-volume")], ["reverb", tr("reverb")], ["chorus", tr("chorus")], ["delay", tr("delay")]] as const).map(([key, label]) => (
        <Slider key={key} t={t} label={label} color={t.accent} max={200} reset={100} value={Math.round(preferences.synth[key] * 100)} onChange={(v) => synth({ [key]: v / 100 })} />
      ))}
      <Labelled label={tr("voice-cap")}><Field t={t} value={String(preferences.synth.maxVoices)} width={80} label={tr("voice-cap")} onCommit={(v) => { const n = Math.round(Number(v)); if (n >= 1 && n <= 1024) synth({ maxVoices: n }); }} /></Labelled>
    </Sheet>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Space", "play-pause"], ["Enter", "stop"], ["A / D", "forward-rewind"], ["R", "start-stop-recording"], ["S / W", "next-previous-track"], ["N / M / ,", "solo-mute-ghost"],
  ["1 / 2", "pencil-tool"], ["Ctrl+1 / 2 / 3", "switch-tab"], ["Ctrl+Z / Ctrl+Shift+Z", "undo"], ["Ctrl+X / C / V", "copy-selection"], ["Ctrl+D", "duplicate"], ["Ctrl+A", "select-all"],
  ["Delete", "delete-selection"], ["Esc", "cancel"], ["↑ / ↓ (Shift: octave)", "transpose"], ["← / →", "select-note"], ["T", "transpose"], ["Q", "quantize"], ["Ctrl+arrows", "scroll-horizontally"],
  ["Ctrl+O / S / Shift+S / N", "file"], ["?", "open-help"],
];

function HelpDialog() {
  const { t, tr, setDialog } = useEditor();
  return (
    <Sheet t={t} title={tr("keyboard-shortcut")} onClose={() => setDialog(null)} width={420}>
      {SHORTCUTS.map(([keys, key]) => (
        <Row key={keys}><Text style={{ width: 170, fontSize: 12, color: t.fg3 }}>{keys}</Text><Text style={{ fontSize: 12, color: t.fg }}>{tr(key)}</Text></Row>
      ))}
      <Text style={{ fontSize: 11, color: t.fg3 }}>MP3 export uses lamejs, Copyright (c) Alex Zhukov and the LAME developers, LGPL-3.0. Licence texts: client/vendor/lamejs/COPYING.LESSER and COPYING. See NOTICE.md.</Text>
    </Sheet>
  );
}

function LanesDialog() {
  const { t, tr, setDialog, preferences, setPreferences, lane, setLane } = useEditor();
  const [custom, setCustom] = useState("");
  const all: LaneMode[] = [...new Set([...DEFAULT_LANES, ...preferences.lanes, "cc91", "cc93", "cc94", "cc71", "cc72", "cc73", "cc74", "cc8"] as LaneMode[])];
  const set = (lanes: LaneMode[]) => {
    const next = lanes.length ? lanes : (["velocity"] as LaneMode[]);
    setPreferences({ lanes: next });
    if (!next.includes(lane)) setLane(next[0]);
  };
  return (
    <Sheet t={t} title={tr("control-settings", "Controller lanes")} onClose={() => setDialog(null)}>
      {all.map((mode) => (
        <Check key={mode} t={t} label={mode.startsWith("cc") ? `${controllerName(Number(mode.slice(2)))} (${mode.toUpperCase()})` : mode === "pitchBend" ? "Pitch Bend" : mode[0].toUpperCase() + mode.slice(1)}
          value={preferences.lanes.includes(mode)} onChange={(on) => set(on ? [...preferences.lanes, mode] : preferences.lanes.filter((x) => x !== mode))} />
      ))}
      <Row>
        <Field t={t} value={custom} width={80} label="Controller number" onCommit={setCustom} />
        <Btn t={t} label="Add CC" onPress={() => { const n = Number(custom); if (custom.trim() && Number.isInteger(n) && n >= 0 && n <= 127 && !preferences.lanes.includes(`cc${n}`)) set([...preferences.lanes, `cc${n}`]); setCustom(""); }} />
        <Btn t={t} label={tr("restore-defaults", "Restore Defaults")} onPress={() => set(DEFAULT_LANES)} />
      </Row>
    </Sheet>
  );
}

function ScaleDialog() {
  const { t, tr, setDialog, scale, setScale } = useEditor();
  const current = scale ?? { root: 0, name: "major" as Scale };
  return (
    <Sheet t={t} title={tr("scale", "Scale")} onClose={() => setDialog(null)} width={420}>
      <Row>{range(12).map((root) => <Btn key={root} t={t} label={pitchName(60 + root).slice(0, -1)} active={scale?.root === root} onPress={() => setScale({ ...current, root })} />)}</Row>
      <Row>{Scale.values.map((name) => <Btn key={name} t={t} label={name[0].toUpperCase() + name.slice(1).replace(/([A-Z])/g, " $1")} active={scale?.name === name} onPress={() => setScale({ ...current, name })} />)}</Row>
      <Row><Btn t={t} label={tr("hide-scale", "Hide Scale")} disabled={!scale} onPress={() => { setScale(null); setDialog(null); }} /></Row>
    </Sheet>
  );
}

function GridDialog() {
  const { t, tr, setDialog, grid, setGrid, step } = useEditor();
  const division = (n: number) => setGrid({ ...grid, division: Math.max(1, Math.min(128, Math.round(n) || grid.division)) });
  return (
    <Sheet t={t} title={tr("quantize")} onClose={() => setDialog(null)}>
      <Row>{[1, 2, 4, 8, 16, 32, 64, 128].map((n) => <Btn key={n} t={t} label={`1/${n}`} active={grid.division === n} onPress={() => division(n)} />)}</Row>
      <Labelled label="1 /"><Btn t={t} label="−" onPress={() => division(grid.division / 2)} /><Field t={t} value={String(grid.division)} width={60} label="Grid division" onCommit={(v) => division(Number(v))} /><Btn t={t} label="+" onPress={() => division(grid.division * 2)} /></Labelled>
      <Check t={t} label={tr("triplet")} value={grid.triplet} onChange={(triplet) => setGrid({ ...grid, triplet, dotted: false })} />
      <Check t={t} label={tr("dotted")} value={grid.dotted} onChange={(dotted) => setGrid({ ...grid, dotted, triplet: false })} />
      <Check t={t} label={tr("snap-to-grid")} value={grid.snap} onChange={(snap) => setGrid({ ...grid, snap })} />
      <Text style={{ fontSize: 11, color: t.fg3 }}>{step} ticks = {gridTicks(grid) / 480} beats</Text>
    </Sheet>
  );
}

function TrackMenu({ track }: { track: Track }) {
  const { t, tr, apply, setDialog, song, toggleGhost, hidden } = useEditor();
  const index = song.tracks.indexOf(track);
  return (
    <Menu t={t} title={track.name} onClose={() => setDialog(null)} items={[
      { label: tr("select-instrument"), onPress: () => setTimeout(() => setDialog({ kind: "instrument", trackId: track.id })) },
      { label: `${tr("channel")}: ${track.isDrums ? 10 : track.channel === undefined ? "auto" : track.channel + 1}`, onPress: () => setTimeout(() => setDialog({ kind: "channel", trackId: track.id })) },
      { label: tr("change-color", "Change color"), onPress: () => setTimeout(() => setDialog({ kind: "color", trackId: track.id })) },
      { label: "Ghost notes", checked: !hidden.has(track.id), onPress: () => toggleGhost(track.id, false) },
      null,
      { label: "Move up", disabled: index <= 0, onPress: () => apply({ type: "move_track", trackId: track.id, index: index - 1 }) },
      { label: "Move down", disabled: index >= song.tracks.length - 1, onPress: () => apply({ type: "move_track", trackId: track.id, index: index + 1 }) },
      { label: tr("duplicate-track"), disabled: song.tracks.length >= MAX_TRACKS, onPress: () => apply({ type: "duplicate_track", trackId: track.id }) },
      { label: tr("delete-track"), disabled: song.tracks.length < 2, onPress: () => apply({ type: "remove_track", trackId: track.id }) },
    ]} />
  );
}

function ChannelDialog({ track }: { track: Track }) {
  const { t, tr, apply, setDialog } = useEditor();
  return (
    <Sheet t={t} title={tr("channel")} onClose={() => setDialog(null)}>
      <Row>{range(16).map((ch) => <Btn key={ch} t={t} label={ch === 9 ? `10 (${tr("rhythm-track")})` : String(ch + 1)} active={track.channel === ch || (ch === 9 && track.isDrums)} onPress={() => { apply({ type: "set_track", trackId: track.id, channel: ch }); setDialog(null); }} />)}</Row>
    </Sheet>
  );
}

function ColorDialog({ track }: { track: Track }) {
  const { t, tr, apply, setDialog, song } = useEditor();
  const set = (color: string | null) => { apply({ type: "set_track", trackId: track.id, color }); setDialog(null); };
  return (
    <Sheet t={t} title={tr("change-color", "Change color")} onClose={() => setDialog(null)}>
      <Row>{PICKABLE_COLORS.map((color) => <Pressable key={color} accessibilityLabel={`Color ${color}`} onPress={() => set(color)} style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: color, borderWidth: trackColor(song.tracks.indexOf(track), track.color) === color ? 3 : 0, borderColor: t.fg }} />)}</Row>
      <Row><Btn t={t} label={tr("reset")} onPress={() => set(null)} /></Row>
    </Sheet>
  );
}

function TimeSignatureDialog({ tick }: { tick: number }) {
  const { t, tr, apply, setDialog, song } = useEditor();
  const current = barAt(song.timeSignatures, tick).signature;
  const [numerator, setNumerator] = useState(current.numerator);
  const [denominator, setDenominator] = useState(current.denominator);
  return (
    <Sheet t={t} title={tr("time-signature")} onClose={() => setDialog(null)}>
      <Row>
        <Field t={t} value={String(numerator)} width={60} label="Numerator" onCommit={(v) => setNumerator(Math.max(1, Math.min(32, Math.round(Number(v)) || numerator)))} />
        <Text style={{ color: t.fg }}>/</Text>
        {([1, 2, 4, 8, 16, 32] as const).map((d) => <Btn key={d} t={t} label={String(d)} active={denominator === d} onPress={() => setDenominator(d)} />)}
      </Row>
      <Row>
        <View style={{ flex: 1 }} />
        <Btn t={t} label={tr("cancel")} onPress={() => setDialog(null)} />
        <Btn t={t} label={tr("ok")} active onPress={() => { apply({ type: "set_time_signature", tick, numerator, denominator }); setDialog(null); }} />
      </Row>
    </Sheet>
  );
}

function InsertTimeDialog({ tick }: { tick: number }) {
  const { t, tr, apply, setDialog, song } = useEditor();
  const signature = barAt(song.timeSignatures, tick).signature;
  const [count, setCount] = useState("1");
  const [unit, setUnit] = useState<"bars" | "beats">("bars");
  return (
    <Sheet t={t} title={tr("insert-time")} onClose={() => setDialog(null)}>
      <Labelled label={tr("insert-time-length")}>
        <Field t={t} value={count} width={60} label="Length" onCommit={setCount} />
        <Btn t={t} label={tr("unit-measures")} active={unit === "bars"} onPress={() => setUnit("bars")} />
        <Btn t={t} label={tr("unit-beats")} active={unit === "beats"} onPress={() => setUnit("beats")} />
      </Labelled>
      <Row>
        <View style={{ flex: 1 }} />
        <Btn t={t} label={tr("cancel")} onPress={() => setDialog(null)} />
        <Btn t={t} label={tr("ok")} active onPress={() => {
          const n = Math.max(1, Math.min(999, Math.round(Number(count)) || 1));
          apply({ type: "insert_time", tick, length: n * (unit === "bars" ? barLength(signature) : beatLength(signature)) });
          setDialog(null);
        }} />
      </Row>
    </Sheet>
  );
}

function RulerMenu({ tick }: { tick: number }) {
  const { t, tr, apply, setDialog, song, range: selection, setRange, seek } = useEditor();
  const bar = barAt(song.timeSignatures, tick);
  const signature = song.timeSignatures.find((s) => s.tick >= bar.start && s.tick < bar.end);
  const short = bar.end - bar.start < barLength(bar.signature);
  const later = (next: Parameters<typeof setDialog>[0]) => () => setTimeout(() => setDialog(next));
  const loop = song.loop;
  return (
    <Menu t={t} title={`${tr("measure", "Bar")} ${bar.index + 1}`} onClose={() => setDialog(null)} items={[
      { label: tr("set-loop-start"), onPress: () => apply({ type: "set_loop", start: tick, end: loop ? Math.max(tick, loop.end) : tick }) },
      { label: tr("set-loop-end"), onPress: () => apply({ type: "set_loop", start: loop ? Math.min(tick, loop.start) : tick, end: tick }) },
      { label: "Clear loop", disabled: !loop, onPress: () => apply({ type: "clear_loop" }) },
      { label: "Move playhead here", onPress: () => seek(tick) },
      null,
      { label: tr("add-time-signature"), onPress: later({ kind: "timeSignature", tick: bar.start }) },
      { label: tr("remove-time-signature"), disabled: !signature || song.timeSignatures.length < 2, onPress: () => signature && apply({ type: "remove_time_signature", tick: signature.tick }) },
      { label: tr("complete-measure"), disabled: !short, onPress: () => apply({ type: "fill_incomplete_bar", tick: bar.start }) },
      { label: tr("delete-incomplete-measure"), disabled: !short, onPress: () => apply({ type: "delete_incomplete_bar", tick: bar.start }) },
      null,
      selection
        ? { label: `${tr("insert-time")} (selection)`, onPress: () => apply({ type: "insert_time", tick: selection.start, length: selection.end - selection.start }) }
        : { label: tr("insert-time"), onPress: later({ kind: "insertTime", tick }) },
      { label: tr("delete-time"), disabled: !selection, onPress: () => { if (selection) { apply({ type: "delete_time", start: selection.start, end: selection.end }); setRange(null); } } },
    ]} />
  );
}

function LyricDialog({ track, tick, eventId }: { track: Track; tick: number; eventId?: string }) {
  const { t, tr, apply, setDialog } = useEditor();
  const current = track.events.find((e) => e.id === eventId);
  const [text, setText] = useState(current?.text ?? "");
  const commit = (value: string) => {
    if (current) apply(value ? { type: "update_events", trackId: track.id, events: [{ id: current.id, text: value }] } : { type: "remove_events", trackId: track.id, eventIds: [current.id] });
    else if (value) apply({ type: "add_events", trackId: track.id, events: [{ id: newId(), tick, type: "lyric", value: 0, text: value }] });
    setDialog(null);
  };
  return (
    <Sheet t={t} title={tr("lyrics", "Lyrics")} onClose={() => setDialog(null)}>
      <Field t={t} value={text} width="100%" label="Lyric" autoFocus onCommit={(v) => setText(v.slice(0, 200))} onDone={(v) => commit(v.trim().slice(0, 200))} />
      <Row>
        <View style={{ flex: 1 }} />
        {current ? <Btn t={t} label={tr("delete")} onPress={() => commit("")} /> : null}
        <Btn t={t} label={tr("cancel")} onPress={() => setDialog(null)} />
        <Btn t={t} label={tr("ok")} active onPress={() => commit(text.trim())} />
      </Row>
    </Sheet>
  );
}

function ValueDialog({ title, value, min, max, apply }: { title: string; value: number; min: number; max: number; apply(value: number): void }) {
  const { t, tr, setDialog } = useEditor();
  const [text, setText] = useState(String(value));
  const submit = (typed: string) => { const n = Number(typed); if (typed.trim() && Number.isFinite(n)) apply(Math.round(Math.max(min, Math.min(max, n)))); setDialog(null); };
  return (
    <Sheet t={t} title={title} onClose={() => setDialog(null)}>
      <Field t={t} value={text} width="100%" label="Value" autoFocus onCommit={setText} onDone={submit} />
      <Row>
        <View style={{ flex: 1 }} />
        <Btn t={t} label={tr("cancel")} onPress={() => setDialog(null)} />
        <Btn t={t} label={tr("ok")} active onPress={() => submit(text)} />
      </Row>
    </Sheet>
  );
}

function EditMenu() {
  const editor = useEditor();
  const { t, tr, setDialog, focus, selected, events, range: selection, canEditNotes } = editor;
  const has = focus === "arrange" ? !!selection : focus === "lane" || focus === "tempo" ? events.size > 0 : selected.size > 0 || events.size > 0;
  const later = (kind: "transpose" | "velocity" | "humanize") => () => setTimeout(() => setDialog({ kind }));
  const notes = focus === "notes" || focus === "arrange";
  const items: (MenuItem | null)[] = [
    { label: tr("undo"), hint: "Ctrl+Z", disabled: !editor.api.canUndo, onPress: editor.api.undo },
    { label: tr("redo"), hint: "Ctrl+Y", disabled: !editor.api.canRedo, onPress: editor.api.redo },
    null,
    { label: tr("cut"), hint: "Ctrl+X", disabled: !has, onPress: editor.cut },
    { label: tr("copy"), hint: "Ctrl+C", disabled: !has, onPress: editor.copy },
    { label: tr("paste"), hint: "Ctrl+V", disabled: !editor.canPaste(), onPress: () => editor.paste() },
    { label: tr("duplicate"), hint: "Ctrl+D", disabled: !has, onPress: editor.duplicate },
    { label: tr("delete"), hint: "Del", disabled: !has, onPress: editor.remove },
    { label: tr("select-all"), hint: "Ctrl+A", onPress: editor.selectAll },
  ];
  if (notes) items.push(
    null,
    { label: tr("transpose"), hint: "T", disabled: !canEditNotes, onPress: later("transpose") },
    { label: tr("one-octave-up"), disabled: !canEditNotes, onPress: () => editor.transpose(12) },
    { label: tr("one-octave-down"), disabled: !canEditNotes, onPress: () => editor.transpose(-12) },
    { label: tr("quantize"), hint: "Q", disabled: !canEditNotes, onPress: editor.quantize },
    { label: tr("humanize"), disabled: !canEditNotes, onPress: later("humanize") },
    { label: tr("velocity", "Velocity"), disabled: !canEditNotes, onPress: later("velocity") },
  );
  return <Menu t={t} title={tr("edit")} onClose={() => setDialog(null)} items={items} />;
}

function FileMenu({ files }: { files: Files }) {
  const { t, tr, setDialog, web } = useEditor();
  return (
    <Menu t={t} title={tr("file")} onClose={() => setDialog(null)} items={[
      { label: tr("new-song"), hint: "Ctrl+N", onPress: files.newSong },
      { label: tr("open-song"), hint: "Ctrl+O", disabled: !web, onPress: () => void files.open() },
      { label: tr("save-song"), hint: "Ctrl+S", disabled: !web, onPress: () => void files.save() },
      { label: tr("save-as"), hint: "Ctrl+Shift+S", disabled: !web, onPress: () => void files.saveAs() },
      { label: tr("download-midi"), disabled: !web, onPress: files.downloadMidi },
      { label: `${tr("export-audio")} (WAV)`, disabled: !web || files.exporting, onPress: () => void files.exportAudio("wav") },
      { label: `${tr("export-audio")} (MP3)`, disabled: !web || files.exporting, onPress: () => void files.exportAudio("mp3") },
    ]} />
  );
}

export function Dialogs({ files }: { files: Files }) {
  const { dialog, song } = useEditor();
  if (!dialog) return null;
  const track = "trackId" in dialog ? song.tracks.find((x) => x.id === dialog.trackId) : undefined;
  switch (dialog.kind) {
    case "transpose": return <TransposeDialog />;
    case "velocity": return <VelocityDialog />;
    case "humanize": return <HumanizeDialog />;
    case "settings": return <SettingsDialog />;
    case "help": return <HelpDialog />;
    case "lanes": return <LanesDialog />;
    case "scale": return <ScaleDialog />;
    case "grid": return <GridDialog />;
    case "edit": return <EditMenu />;
    case "file": return <FileMenu files={files} />;
    case "tracks": return null;
    case "instrument": return track ? <InstrumentDialog track={track} eventId={dialog.eventId} /> : null;
    case "track": return track ? <TrackMenu track={track} /> : null;
    case "channel": return track ? <ChannelDialog track={track} /> : null;
    case "color": return track ? <ColorDialog track={track} /> : null;
    case "timeSignature": return <TimeSignatureDialog tick={dialog.tick} />;
    case "insertTime": return <InsertTimeDialog tick={dialog.tick} />;
    case "ruler": return <RulerMenu tick={dialog.tick} />;
    case "lyric": return <LyricsFor tick={dialog.tick} eventId={dialog.eventId} />;
    case "value": return <ValueDialog {...dialog} />;
  }
}

function LyricsFor({ tick, eventId }: { tick: number; eventId?: string }) {
  const { track } = useEditor();
  return track ? <LyricDialog track={track} tick={tick} eventId={eventId} /> : null;
}
