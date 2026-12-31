# Amble Music Control

An optional add-on, downloaded from Settings > Plugins. It edits a multitrack MIDI song in a main workspace panel
while the workspace's Amble agent edits the same song through native tools (`get_music_editor`, `apply_music_edit`,
`export_music_midi`, `undo_music_edit`, `redo_music_edit`). It adds no AI chat, model picker or provider key.

The panel has a piano roll, controller lanes, arrange, tempo, event list and vertical views, MIDI file open and save,
WAV and MP3 export (MP3 by lamejs, LGPL; see `NOTICE.md`), MIDI keyboard recording and user SoundFonts. `docs/signal-parity.md` compares it with Signal.

The panel is adapted from Signal (MIT, `ryohey/signal`); see `NOTICE.md`. The engine, history and agent tools are original.
Decision record: `docs/ADR-music-editor.md`.

```sh
npm run typecheck
npm test
```
