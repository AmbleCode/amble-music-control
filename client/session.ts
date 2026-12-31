import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyOperation } from "../shared/operations";
import type { Operation, Song, SongSnapshot } from "../shared/song";
import { useMusicEditorRpc } from "./rpc";
import { createSongPlayer, type SongPlayer } from "./audio/player";

export interface MusicApi {
  song: Song;
  revision: number;
  canUndo: boolean;
  canRedo: boolean;
  busy: boolean;
  error: string | null;
  /** Send one operation. Optimistic where the result is known; conflicts reload the song. */
  apply(operation: Operation): void;
  undo(): void;
  redo(): void;
  /** Tick under the playhead, or null when stopped. */
  playTick: number | null;
  playing: boolean;
  play(fromTick: number): void;
  /** Stops and returns where the playhead was, or null when it was not playing. */
  stop(): number | null;
  player: SongPlayer;
}

/** The expected result of an edit, shown until the server answers. Whole-song replacements wait for it. */
function preview(song: Song, op: Operation): Song {
  if (op.type === "new_song" || op.type === "import_midi") return song;
  try {
    return applyOperation(structuredClone(song), op);
  } catch {
    return song;
  }
}

const errorCode = (e: unknown) => (e instanceof Error ? e.message.split(":")[0].slice(0, 60) : "MUSIC_EDITOR_ERROR");

/** Loads the shared song, serialises edits against the latest revision and drives playback. */
export function useMusicSession(input: { hostId: string; projectId: string; workspaceId: string; visible: boolean }) {
  const { hostId, projectId, workspaceId, visible } = input;
  const queryClient = useQueryClient();
  const rpc = useMusicEditorRpc();
  const queryKey = useMemo(() => ["music-editor", hostId, projectId, workspaceId], [hostId, projectId, workspaceId]);
  const scope = useMemo(() => ({ projectId, workspaceId }), [projectId, workspaceId]);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());

  const query = useQuery({
    queryKey,
    queryFn: () => rpc.get(scope),
    retry: false,
    // Agent edits arrive by polling; a poll never replaces a snapshot while an edit is running.
    refetchInterval: visible && pending === 0 ? 2_500 : false,
  });
  const snapshot = query.data;
  const latest = useRef<SongSnapshot | undefined>(undefined);
  latest.current = snapshot;
  const { refetch } = query;

  const store = useCallback((next: SongSnapshot) => {
    latest.current = next;
    queryClient.setQueryData(queryKey, next);
  }, [queryClient, queryKey]);

  const send = useCallback((optimistic: Operation | null, call: (revision: number) => Promise<SongSnapshot>) => {
    const current = latest.current;
    if (optimistic && current) store({ ...current, song: preview(current.song, optimistic) });
    setPending((n) => n + 1);
    setError(null);
    chain.current = chain.current.then(async () => {
      try {
        const base = latest.current;
        if (!base) return;
        store(await call(base.revision));
      } catch (failure) {
        setError(errorCode(failure));
        await refetch();
      } finally {
        setPending((n) => n - 1);
      }
    });
  }, [refetch, store]);

  const apply = useCallback((operation: Operation) => {
    void queryClient.cancelQueries({ queryKey });
    send(operation, (expectedRevision) => rpc.apply({ ...scope, expectedRevision, operation }));
  }, [queryClient, queryKey, rpc, scope, send]);
  const undo = useCallback(() => send(null, (expectedRevision) => rpc.undo({ ...scope, expectedRevision })), [rpc, scope, send]);
  const redo = useCallback(() => send(null, (expectedRevision) => rpc.redo({ ...scope, expectedRevision })), [rpc, scope, send]);

  const player = useMemo(() => createSongPlayer(), []);
  const [playTick, setPlayTick] = useState<number | null>(null);
  useEffect(() => player.subscribe(setPlayTick), [player]);
  useEffect(() => () => player.dispose(), [player]);
  useEffect(() => { if (!visible) player.stop(); }, [player, visible]);

  const song = snapshot?.song;
  useEffect(() => { if (song) player.update(song); }, [player, song]);
  const api: MusicApi | null = useMemo(() => {
    if (!snapshot || !song) return null;
    return {
      song,
      revision: snapshot.revision,
      canUndo: snapshot.canUndo,
      canRedo: snapshot.canRedo,
      busy: pending > 0,
      error,
      apply,
      undo,
      redo,
      playTick,
      playing: playTick !== null,
      play: (fromTick: number) => player.play(latest.current?.song ?? song, fromTick),
      stop: () => player.stop(),
      player,
    };
  }, [apply, error, pending, playTick, player, redo, snapshot, song, undo]);

  return { api, query };
}
