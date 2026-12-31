# Notice

Music Control is an Amble extension. The server, song model, operations, undo history, agent
tools and playback engine are original Amble code.

## Signal

Parts of this add-on are copied or adapted from the Signal MIDI editor (MIT, `ryohey/signal`,
Copyright (c) 2016 ryohey; full text in `LICENSE-signal`).

The first panel was adapted from commit `af3c0377996ae15494cc3812021ef993eec11ba3`. The feature parity
work was taken from commit `5766e521adaab8ec1944695d8e1f6fb8a2a4019a`.

Copied:

- `client/i18n/signal-strings.ts` (Signal's `app/src/localize/localization.ts`)
- `shared/gm.ts` (General MIDI program and drum kit names; the string type changed)
- `shared/scale.ts` (scale intervals)

Adapted to React Native, the Amble palette and the shared song model (layout, metrics, interaction and
behaviour, including keyboard shortcuts): `client/geometry.ts`, `client/theme.ts`, `client/ui.tsx`,
`client/editor.ts`, `client/files.ts`, `client/layout/*` and the editing operations in `shared/`.

No Signal runtime is imported. No Signal asset is bundled: its `A320U.sf2` SoundFont is licensed under
GPL v2 and is not included. SoundFonts a user adds stay in that user's browser storage.
