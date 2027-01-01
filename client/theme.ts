import { createContext, useContext } from "react";
import type { PluginTheme } from "@amble/plugin";

export const EditorThemeContext = createContext<PluginTheme | null>(null);

export function useEditorTheme(): PluginTheme {
  const theme = useContext(EditorThemeContext);
  if (!theme) throw new Error("MUSIC_EDITOR_THEME");
  return theme;
}

/** `#rgb`/`#rrggbb` colour with an alpha; any other colour string is returned unchanged. */
export function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!hex) return color;
  const d = hex[1].length === 3 ? hex[1].replace(/./g, "$&$&") : hex[1];
  const ch = (o: number) => parseInt(d.slice(o, o + 2), 16);
  return `rgba(${ch(0)}, ${ch(2)}, ${ch(4)}, ${Math.min(1, Math.max(0, alpha))})`;
}

/**
 * Signal's layered surfaces (toolbar, track list, ruler, roll background, key rows, grid lines)
 * mapped onto the host palette so Amble decides the colours.
 */
export function editorTokens(theme: PluginTheme) {
  const c = theme.colors;
  return {
    bg: c.surface0,
    bg1: c.surface1,
    bg2: c.surface2,
    hover: withAlpha(c.foreground, 0.07),
    border: c.border,
    fg: c.foreground,
    fg2: withAlpha(c.foreground, 0.78),
    fg3: c.foregroundMuted,
    accent: c.accent,
    accentSoft: withAlpha(c.accent, 0.22),
    accentFg: c.accentForeground,
    danger: c.statusDanger,
    /** Roll background and row shading. */
    rollBg: c.surface0,
    whiteRow: withAlpha(c.foreground, 0.03),
    blackRow: withAlpha("#000000", 0.18),
    gridBar: withAlpha(c.foreground, 0.32),
    gridBeat: withAlpha(c.foreground, 0.16),
    gridStep: withAlpha(c.foreground, 0.07),
    whiteKey: c.foreground,
    blackKey: c.surface2,
    keyInk: c.surface0,
    selection: withAlpha(c.accent, 0.25),
  } as const;
}
export type EditorTokens = ReturnType<typeof editorTokens>;

export const LAYOUT = { trackListWidth: 220, controlHeight: 26, narrow: 640 } as const;

/** Per-track fallback colours; a track's own colour wins. */
export const TRACK_COLORS = ["#6a9bd8", "#e8a44a", "#8cc79a", "#b48ae0", "#d98f8f", "#5fc4c4", "#d6c35a", "#e07aa8"] as const;
export const trackColor = (index: number, color: string | null) => color ?? TRACK_COLORS[index % TRACK_COLORS.length];
/** Choices offered for a track's own colour. */
export const PICKABLE_COLORS = [...TRACK_COLORS, "#f26d6d", "#f2a26d", "#f2e26d", "#8ef26d", "#6df2c4", "#6dc0f2", "#8a6df2", "#f26dd8"] as const;
