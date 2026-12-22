import { describe, expect, it } from "vitest";
import { PPQ, type Note } from "../shared/song";
import { dragNote, gridLines, hitTest, notesInRect, pitchToY, snapTick, tickToX, xToTick, yToPitch, yToVelocity, ticksPerBar } from "./geometry";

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
  it("snaps to the grid", () => {
    expect(snapTick(700, 240)).toBe(480);
    expect(snapTick(700, 240, "round")).toBe(720);
    expect(snapTick(-10, 240, "round")).toBe(0);
    expect(snapTick(7.4, 1)).toBe(7);
  });
  it("builds bar and beat lines", () => {
    const lines = gridLines(0, ticksPerBar(4, 4), PPQ, 4, 4);
    expect(lines.map((l) => l.kind)).toEqual(["bar", "beat", "beat", "beat", "bar"]);
    expect(ticksPerBar(3, 4)).toBe(PPQ * 3);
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
  it("drags notes with snapping", () => {
    expect(dragNote(note(), "move", 250, 2, 240)).toMatchObject({ tick: 720, pitch: 62 });
    expect(dragNote(note(), "resize-end", -9999, 0, 240).duration).toBe(1);
    expect(dragNote(note(), "resize-start", 240, 0, 240)).toMatchObject({ tick: 720, duration: 240 });
  });
  it("maps velocity lane height", () => {
    expect(yToVelocity(0, 100)).toBe(127);
    expect(yToVelocity(100, 100)).toBe(1);
  });
});
