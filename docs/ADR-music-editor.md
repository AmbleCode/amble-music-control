# Music editor add-on: source chosen from Signal and openDAW

- Status: Proposed (2026-12-22). Built on the owner's request to compare, choose and make the plugin. Not released.
- Scope: Amble Music editor add-on, in its own repository (to be created as `AmbleCode/amble-music-control` once the owner approves).
- Number: take the next free number in private `docs/adr/` when this is filed (0433 was free on 2026-12-22).

## Context

The owner pointed at TEMPU (`ethanplusai/tempu`, MIT, 136 stars): a macOS-only Swift music app whose chat panel
wraps Codex, Claude Code or Ollama. Amble wants the same idea as Video Editor: an editor in the workspace panel,
driven by the native Amble chat and agents, with no second AI chat.

## Candidates

| | Stars | Licence | Stack | Fit |
| --- | --- | --- | --- | --- |
| Audacity, LMMS, Ardour, Zrythm | 3k to 19k | GPL / AGPL | native C++ | Cannot run in a plugin panel. |
| openDAW (`andremichelle/openDAW`) | 2.6k | AGPL-3.0 | TypeScript, web | Full DAW, but its UI and engine carry AGPL. Adapting its UI would put Amble's add-on under AGPL terms. Its README also asks contributors to document AI use. |
| Signal (`ryohey/signal`) | 2.4k | MIT | TypeScript, web | MIDI editor with a clean model (tracks, notes, tempo). UI structure can be adapted with notice. |
| waveform-playlist | 1.7k | MIT | TypeScript, web | Audio timeline widget, not an editor. |

## Decision

Signal. It is the most popular MIT-licensed web music editor, so it fits the rule "copy and adapt a known good MIT
solution with notices", and its track/note model is small enough for agents to drive through structured operations.
openDAW is the closer match for a full multitrack audio DAW, but only adaptable if the owner accepts AGPL for the
add-on or secures a separate licence; it stays a later option.

## What is built

- Original engine: song model, one history shared by panel and agents, durable store in the host data directory.
- Agent tools through `list_extensions`/`call_extension`: `get_music_editor`, `apply_music_edit`, `undo_music_edit`, `redo_music_edit`.
- Panel UI adapted from Signal's structure (toolbar, track list, piano roll, keyboard, velocity lane), recoloured
  to the Amble palette in React Native primitives. No Signal runtime, Firebase, or account code.
- Local Web Audio playback with a small built-in synth; Standard MIDI File import and export.
- No AI chat, model picker or provider key in the add-on.

## Update 2026-12-31: Signal feature parity

Owner request: every Signal feature built in. See `signal-parity.md` for the state and the owner decisions. MP3 export uses lamejs (LGPL; see `NOTICE.md`).
The song now holds controller, pitch bend, program and lyric events, several time signatures and a loop.

## Not proposed

Audio recording, sample libraries, VST/plugin hosting, cloud songs, community sharing, Firebase.
