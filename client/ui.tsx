import { useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, TextInput, View, type GestureResponderEvent } from "react-native";
import { LAYOUT, type EditorTokens } from "./theme";

export function Btn({ t, label, onPress, active, disabled, title, width }: {
  t: EditorTokens; label: ReactNode; onPress(): void; active?: boolean; disabled?: boolean; title?: string; width?: number;
}) {
  return (
    <Pressable
      accessibilityLabel={title}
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
      <Text style={{ fontSize: 12, fontWeight: "600", color: active ? t.accentFg : t.fg }}>{label}</Text>
    </Pressable>
  );
}

/** Text that commits on blur or Enter; reverts when the value is not accepted. */
export function Field({ t, value, onCommit, width, align }: {
  t: EditorTokens; value: string; onCommit(text: string): void; width: number; align?: "left" | "center";
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => { if (text !== value) onCommit(text); };
  return (
    <TextInput
      value={text}
      onChangeText={setText}
      onBlur={commit}
      onSubmitEditing={commit}
      selectTextOnFocus
      style={{
        width, height: LAYOUT.controlHeight, paddingHorizontal: 6, fontSize: 12, color: t.fg,
        textAlign: align ?? "left", backgroundColor: t.bg2, borderRadius: 6, borderWidth: 1, borderColor: t.border,
      }}
    />
  );
}

/** Horizontal 0-127 bar; press or drag to set. */
export function Slider({ t, value, onChange, label, color }: {
  t: EditorTokens; value: number; onChange(value: number): void; label: string; color: string;
}) {
  const [width, setWidth] = useState(1);
  const [draft, setDraft] = useState<number | null>(null);
  const read = (e: GestureResponderEvent) => Math.max(0, Math.min(127, Math.round((e.nativeEvent.locationX / width) * 127)));
  const shown = draft ?? value;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Text style={{ width: 22, fontSize: 10, color: t.fg3 }}>{label}</Text>
      <View
        onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width))}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => setDraft(read(e))}
        onResponderMove={(e) => setDraft(read(e))}
        onResponderRelease={(e) => { const v = read(e); setDraft(null); if (v !== value) onChange(v); }}
        onResponderTerminate={() => setDraft(null)}
        style={{ flex: 1, height: 12, justifyContent: "center" }}
      >
        <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: t.bg2 }}>
          <View style={{ width: `${(shown / 127) * 100}%`, height: 4, borderRadius: 2, backgroundColor: color }} />
        </View>
      </View>
      <Text style={{ width: 24, fontSize: 10, color: t.fg3, textAlign: "right" }}>{shown}</Text>
    </View>
  );
}
