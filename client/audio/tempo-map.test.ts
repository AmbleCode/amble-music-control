import { describe, expect, it } from "vitest";
import { PPQ } from "../../shared/song";
import { buildTempoMap, secondsToTick, tickToSeconds } from "./tempo-map";

describe("tempo map", () => {
  it("converts at a constant tempo", () => {
    const map = buildTempoMap([{ tick: 0, bpm: 120 }]);
    expect(tickToSeconds(map, PPQ)).toBeCloseTo(0.5);
    expect(tickToSeconds(map, PPQ * 4)).toBeCloseTo(2);
    expect(secondsToTick(map, 2)).toBeCloseTo(PPQ * 4);
  });
  it("honours tempo changes", () => {
    const map = buildTempoMap([{ tick: PPQ * 4, bpm: 60 }, { tick: 0, bpm: 120 }]);
    expect(tickToSeconds(map, PPQ * 4)).toBeCloseTo(2);
    expect(tickToSeconds(map, PPQ * 5)).toBeCloseTo(3);
    expect(secondsToTick(map, 3)).toBeCloseTo(PPQ * 5);
    for (const tick of [0, 100, 1919, 1920, 5000]) expect(secondsToTick(map, tickToSeconds(map, tick))).toBeCloseTo(tick, 6);
  });
  it("fills a missing tick-0 tempo and replaces duplicates", () => {
    const map = buildTempoMap([{ tick: 480, bpm: 60 }]);
    expect(tickToSeconds(map, 480)).toBeCloseTo(1);
    const dup = buildTempoMap([{ tick: 0, bpm: 60 }, { tick: 0, bpm: 120 }]);
    expect(dup).toHaveLength(1);
    expect(tickToSeconds(dup, PPQ)).toBeCloseTo(0.5);
  });
  it("defaults when empty and clamps negatives", () => {
    const map = buildTempoMap([]);
    expect(tickToSeconds(map, -5)).toBe(0);
    expect(secondsToTick(map, -1)).toBe(0);
  });
});
