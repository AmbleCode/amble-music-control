import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, TextInput, View, type GestureResponderEvent } from "react-native";
import { LAYOUT, type EditorTokens } from "./theme";

export function Btn({ t, label, onPress, active, disabled, title, width }: {
  t: EditorTokens; label: ReactNode; onPress(): void; active?: boolean; disabled?: boolean; title?: string; width?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title ?? (typeof label === "string" ? label : undefined)}
      // @ts-expect-error web tooltip
      title={title}
      disabled={disabled}
      onPress={onPress}
      style={(state) => ({
        height: LAYOUT.controlHeight,
        minWidth: width ?? LAYOUT.controlHeight,
        paddingHorizontal: 8,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 6,
        opacity: disabled ? 0.4 : 1,
        backgroundColor: active ? t.accent : (state as { hovered?: boolean }).hovered ? t.hover : "transparent",
      })}
    >
      <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: "600", color: active ? t.accentFg : t.fg }}>{label}</Text>
    </Pressable>
  );
}

/** Text that commits on blur or Enter; reverts when the value is not accepted. */
export function Field({ t, value, onCommit, width, align, label, autoFocus, onDone }: {
  t: EditorTokens; value: string; onCommit(text: string): void; width: number | "100%"; align?: "left" | "center"; label?: string; autoFocus?: boolean; /** Enter, with what was typed: a dialog's OK. */ onDone?(text: string): void;
}) {
  const [text, setText] = useState(value);
  // Enter commits and then blurs; only the first of the two may act.
  const dirty = useRef(false);
  const [settled, setSettled] = useState(0);
  useEffect(() => { setText(value); dirty.current = false; }, [value, settled]);
  const commit = () => {
    if (!dirty.current) return;
    dirty.current = false;
    if (text !== value) onCommit(text);
    // Shows the accepted value again, or the old one when the new one was refused.
    setSettled((n) => n + 1);
  };
  return (
    <TextInput
      accessibilityLabel={label}
      value={text}
      autoFocus={autoFocus}
      onChangeText={(next) => { dirty.current = true; setText(next); }}
      onBlur={commit}
      onSubmitEditing={() => { commit(); onDone?.(text); }}
      selectTextOnFocus
      style={{
        width, height: LAYOUT.controlHeight, paddingHorizontal: 6, fontSize: 12, color: t.fg,
        textAlign: align ?? "left", backgroundColor: t.bg2, borderRadius: 6, borderWidth: 1, borderColor: t.border,
      }}
    />
  );
}

/** Horizontal bar; press or drag to set. Double press returns to `reset`. */
export function Slider({ t, value, onChange, label, color, max = 127, reset }: {
  t: EditorTokens; value: number; onChange(value: number): void; label: string; color: string; max?: number; reset?: number;
}) {
  const [width, setWidth] = useState(1);
  const [draft, setDraft] = useState<number | null>(null);
  const [pressedAt, setPressedAt] = useState(0);
  const read = (e: GestureResponderEvent) => Math.max(0, Math.min(max, Math.round((e.nativeEvent.locationX / width) * max)));
  const shown = draft ?? value;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Text numberOfLines={1} style={{ minWidth: 22, fontSize: 10, color: t.fg3 }}>{label}</Text>
      <View
        accessibilityLabel={label}
        onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width))}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => setDraft(read(e))}
        onResponderMove={(e) => setDraft(read(e))}
        onResponderRelease={(e) => {
          const again = reset !== undefined && Date.now() - pressedAt < 300;
          const v = again ? reset : read(e);
          setPressedAt(Date.now());
          setDraft(null);
          if (v !== value) onChange(v);
        }}
        onResponderTerminate={() => setDraft(null)}
        style={{ flex: 1, height: 16, justifyContent: "center" }}
      >
        <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: t.bg2 }}>
          <View style={{ width: `${(shown / max) * 100}%`, height: 4, borderRadius: 2, backgroundColor: color }} />
        </View>
      </View>
      <Text style={{ width: 28, fontSize: 10, color: t.fg3, textAlign: "right" }}>{shown}</Text>
    </View>
  );
}

export function Check({ t, label, value, onChange }: { t: EditorTokens; label: string; value: boolean; onChange(value: boolean): void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 28 }}>
      <View style={{ width: 16, height: 16, borderRadius: 4, borderWidth: 1, borderColor: value ? t.accent : t.border, backgroundColor: value ? t.accent : "transparent", alignItems: "center", justifyContent: "center" }}>
        {value ? <Text style={{ color: t.accentFg, fontSize: 11 }}>✓</Text> : null}
      </View>
      <Text style={{ flex: 1, fontSize: 12, color: t.fg }}>{label}</Text>
    </Pressable>
  );
}

/** A dialog over the panel. */
export function Sheet({ t, title, onClose, children, width = 320 }: { t: EditorTokens; title: string; onClose(): void; children: ReactNode; width?: number }) {
  return (
    <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", padding: 12, zIndex: 20 }}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" }} />
      <View style={{ width: "100%", maxWidth: width, maxHeight: "100%", backgroundColor: t.bg1, borderRadius: 10, borderWidth: 1, borderColor: t.border }}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: t.border }}>
          <Text style={{ flex: 1, fontSize: 13, fontWeight: "700", color: t.fg }}>{title}</Text>
          <Btn t={t} label="✕" title="Close" onPress={onClose} />
        </View>
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 12, gap: 8 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      </View>
    </View>
  );
}

export interface MenuItem { label: string; hint?: string; onPress?(): void; disabled?: boolean; checked?: boolean }

export function Menu({ t, title, items, onClose }: { t: EditorTokens; title: string; items: (MenuItem | null)[]; onClose(): void }) {
  return (
    <Sheet t={t} title={title} onClose={onClose} width={260}>
      {items.map((item, i) => item ? (
        <Pressable key={i} accessibilityRole="menuitem" accessibilityLabel={item.label} disabled={item.disabled} onPress={() => { onClose(); item.onPress?.(); }}
          style={(state) => ({ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, minHeight: 30, borderRadius: 6, opacity: item.disabled ? 0.4 : 1, backgroundColor: (state as { hovered?: boolean }).hovered ? t.hover : "transparent" })}>
          <Text style={{ flex: 1, fontSize: 12, color: t.fg }}>{item.checked ? "✓ " : ""}{item.label}</Text>
          {item.hint ? <Text style={{ fontSize: 10, color: t.fg3 }}>{item.hint}</Text> : null}
        </Pressable>
      ) : <View key={i} style={{ height: 1, backgroundColor: t.border }} />)}
    </Sheet>
  );
}

export const Divider = ({ t }: { t: EditorTokens }) => <View style={{ width: 1, height: 20, backgroundColor: t.border }} />;

/** One line of controls that scrolls sideways when the panel is narrow. */
export function Bar({ t, children }: { t: EditorTokens; children: ReactNode }) {
  return (
    <ScrollView horizontal keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 0, backgroundColor: t.bg1, borderBottomWidth: 1, borderBottomColor: t.border }}
      contentContainerStyle={{ flexGrow: 1, alignItems: "center", gap: 4, paddingHorizontal: 8, height: 38 }}>
      {children}
    </ScrollView>
  );
}
