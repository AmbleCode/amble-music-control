import { describe, expect, it } from "vitest";
import { PPQ, type Note } from "../shared/song";
import { DEFAULT_GRID, contentTicks, dragNotes, gridLines, gridTicks, hitTest, notesInRect, pitchToY, snapToGrid, tickToX, xToTick, yToPitch, yToVelocity } from "./geometry";

const four = [{ tick: 0, numerator: 4, denominator: 4 as const }];

const note = (o: Partial<Note> = {}): Note => ({ id: "a", tick: 480, duration: 480, pitch: 60, velocity: 100, ...o });

describe("geometry", () => {
  it("converts ticks and x both ways", () => {
    expect(tickToX(480, 0.1)).toBeCloseTo(48);
    expect(xToTick(48, 0.1)).toBeCloseTo(480);
  });
  it("converts pitch and y both ways", () => {
    expect(pitchToY(127, 16)).toBe(0);
    expect(pitchToY(0, 16)).toBe(127 * 16);
    expect(yToPitch(pitchToY(60, 16) + 5, 16)).toBe(60);
    expect(yToPitch(-50, 16)).toBe(127);
    expect(yToPitch(99999, 16)).toBe(0);
  });
  it("snaps within the bar", () => {
    expect(gridTicks(DEFAULT_GRID)).toBe(240);
    expect(gridTicks({ ...DEFAULT_GRID, triplet: true })).toBe(160);
    expect(gridTicks({ ...DEFAULT_GRID, dotted: true })).toBe(360);
    expect(snapToGrid(700, DEFAULT_GRID, four, "floor")).toBe(480);
    expect(snapToGrid(700, DEFAULT_GRID, four)).toBe(720);
    expect(snapToGrid(-10, DEFAULT_GRID, four)).toBe(0);
    expect(snapToGrid(701, { ...DEFAULT_GRID, snap: false }, four)).toBe(701);
    // A whole-note grid in 3/4 starts at the bar, and dotted steps start again on each bar.
    const three = [{ tick: 0, numerator: 3, denominator: 4 as const }];
    expect(snapToGrid(1500, { ...DEFAULT_GRID, division: 1 }, three, "floor")).toBe(1440);
    expect(snapToGrid(1920 + 10, { ...DEFAULT_GRID, dotted: true }, four, "floor")).toBe(1920);
  });
  it("builds bar and beat lines across a signature change", () => {
    expect(gridLines(0, 1920, PPQ, four).map((l) => l.kind)).toEqual(["bar", "beat", "beat", "beat", "bar", "beat", "beat", "beat"]);
    const lines = gridLines(0, 1500, PPQ, [...four, { tick: 960, numerator: 3, denominator: 4 as const }]);
    expect(lines.filter((l) => l.kind === "bar").map((l) => l.tick)).toEqual([0, 960]);
  });
  it("lays out at least sixteen bars", () => {
    expect(contentTicks({ tracks: [], timeSignatures: four })).toBe(16 * 1920);
  });
  it("hit-tests body and edges", () => {
    const notes = [note()];
    const y = pitchToY(60, 16) + 8;
    expect(hitTest(notes, 48 + 24, y, 0.1, 16)).toEqual({ noteId: "a", zone: "body" });
    expect(hitTest(notes, 48 + 1, y, 0.1, 16)?.zone).toBe("start");
    expect(hitTest(notes, 96 - 1, y, 0.1, 16)?.zone).toBe("end");
    expect(hitTest(notes, 10, y, 0.1, 16)).toBeNull();
    expect(hitTest(notes, 60, y + 20, 0.1, 16)).toBeNull();
  });
  it("selects notes in a rectangle", () => {
    const notes = [note(), note({ id: "b", tick: 4800 })];
    expect(notesInRect(notes, { x: 0, y: 0, width: 200, height: 3000 }, 0.1, 16)).toEqual(["a"]);
  });
  it("drags several notes together and stops them at the start", () => {
    const snap = (tick: number) => Math.round(tick / 240) * 240;
    const a = note(), b = note({ id: "b", tick: 960, pitch: 64 });
    expect(dragNotes([a], a, "move", 250, 2, snap, 240)[0]).toMatchObject({ tick: 720, pitch: 62 });
    expect(dragNotes([a, b], b, "move", -5000, 0, snap, 240).map((n) => n.tick)).toEqual([0, 480]);
    expect(dragNotes([a], a, "move", 0, 1, snap, 240)[0].tick).toBe(480);
    expect(dragNotes([a], a, "resize-end", -9999, 0, snap, 240)[0].duration).toBe(240);
    expect(dragNotes([a], a, "resize-start", 240, 0, snap, 240)[0]).toMatchObject({ tick: 720, duration: 240 });
  });
  it("maps velocity lane height", () => {
    expect(yToVelocity(0, 100)).toBe(127);
    expect(yToVelocity(100, 100)).toBe(1);
  });
});
