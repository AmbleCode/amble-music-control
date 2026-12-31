import { PPQ, type TimeSignature } from "./song";

export const barLength = (s: Pick<TimeSignature, "numerator" | "denominator">) => Math.round((PPQ * 4 * s.numerator) / s.denominator);
export const beatLength = (s: Pick<TimeSignature, "denominator">) => Math.round((PPQ * 4) / s.denominator);

export interface Bar { index: number; start: number; end: number; signature: TimeSignature }

/** Bars from the start of the song up to and including the one that reaches `toTick`. A new signature cuts the bar before it short. */
export function barsUntil(signatures: readonly TimeSignature[], toTick: number): Bar[] {
  const sorted = [...signatures].sort((a, b) => a.tick - b.tick);
  const bars: Bar[] = [];
  let start = 0;
  let s = 0;
  while (start <= toTick && bars.length < 20000) {
    while (s + 1 < sorted.length && sorted[s + 1].tick <= start) s++;
    const signature = sorted[s];
    let end = start + barLength(signature);
    const next = sorted[s + 1];
    if (next && next.tick < end) end = next.tick;
    bars.push({ index: bars.length, start, end, signature });
    start = end;
  }
  return bars;
}

export function barAt(signatures: readonly TimeSignature[], tick: number): Bar {
  const bars = barsUntil(signatures, tick);
  return bars[bars.length - 1];
}

/** Start of the next bar. */
export const nextBarTick = (signatures: readonly TimeSignature[], tick: number) => barAt(signatures, tick).end;
/** Start of this bar, or of the one before when already on a bar line. */
export function previousBarTick(signatures: readonly TimeSignature[], tick: number): number {
  return tick <= 0 ? 0 : barAt(signatures, tick - 1).start;
}

/** `bar:beat:tick`, one based, as Signal's transport shows it. */
export function formatPosition(signatures: readonly TimeSignature[], tick: number): string {
  const bar = barAt(signatures, tick);
  const beat = beatLength(bar.signature);
  const offset = Math.round(tick) - bar.start;
  return `${bar.index + 1}:${Math.floor(offset / beat) + 1}:${String(offset % beat).padStart(3, "0")}`;
}
