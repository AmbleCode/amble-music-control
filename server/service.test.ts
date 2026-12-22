import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createMusicEditorService } from "./service";

const scope = { projectId: "p", workspaceId: "w" };
describe("music editor service", () => {
  it("edits, undoes, redoes and rejects stale revisions", async () => {
    const svc = createMusicEditorService({ dataDirectory: await mkdtemp(path.join(os.tmpdir(), "me-")) });
    let s = await svc.snapshot(scope);
    s = await svc.apply(scope, s.revision, { type: "add_notes", trackId: "t1", notes: [{ tick: 0, duration: 480, pitch: 60 }, { tick: 480, duration: 480, pitch: 64 }] });
    expect(s.song.tracks[0].notes).toHaveLength(2);
    s = await svc.apply(scope, s.revision, { type: "transpose", trackId: "t1", semitones: 12 });
    expect(s.song.tracks[0].notes[0].pitch).toBe(72);
    await expect(svc.apply(scope, 1, { type: "set_title", title: "x" })).rejects.toThrow(/CONFLICT/);
    s = await svc.undo(scope, s.revision);
    expect(s.song.tracks[0].notes[0].pitch).toBe(60);
    s = await svc.redo(scope, s.revision);
    expect(s.song.tracks[0].notes[0].pitch).toBe(72);
  });
});
