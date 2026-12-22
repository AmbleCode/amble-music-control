# Amble music editor extension

An optional add-on, downloaded from Settings > Plugins. It edits a multitrack MIDI song in a main workspace panel
while the workspace's Amble agent edits the same song through native tools (`get_music_editor`, `apply_music_edit`,
`undo_music_edit`, `redo_music_edit`). It adds no AI chat, model picker or provider key.

The panel UI is adapted from Signal (MIT, `ryohey/signal`); see `NOTICE.md`. The engine, history and agent tools are original.
Decision record: `docs/ADR-music-editor.md`.

```sh
npm run typecheck
npm test
```
