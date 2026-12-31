/** Signal's translations, looked up by its keys; English text is the fallback. */
import { language } from "../platform";
import strings from "./signal-strings";

export const LANGUAGES = [
  ["en", "English"], ["fr", "Français"], ["ja", "日本語"], ["zh-Hans", "简体中文"], ["zh-Hant", "繁體中文"], ["sk", "Slovenčina"],
] as const;
export type Language = (typeof LANGUAGES)[number][0];
export type Translate = (key: keyof typeof strings.en | (string & {}), fallback?: string) => string;

export function defaultLanguage(): Language {
  const tag = language();
  if (tag.startsWith("zh")) return /tw|hk|hant/i.test(tag) ? "zh-Hant" : "zh-Hans";
  return LANGUAGES.find(([code]) => tag.startsWith(code))?.[0] ?? "en";
}

export function translator(code: Language): Translate {
  const table = strings as unknown as Record<string, Record<string, string>>;
  return (key, fallback) => table[code]?.[key] ?? table.en[key] ?? fallback ?? key;
}
