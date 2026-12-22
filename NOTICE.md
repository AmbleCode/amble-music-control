# Notice

Music editor is an Amble extension. The server, song model, operations, undo history, agent
tools and playback engine are original Amble code.

## Signal UI port

The panel's UI is a near 1:1 port of the Signal MIDI editor (MIT, `ryohey/signal`, commit
`af3c0377996ae15494cc3812021ef993eec11ba3`, Copyright (c) 2016 ryohey; full text in
`LICENSE-signal`), recoloured to the Amble host palette.

What is adapted is layout structure, metrics and the interaction model: top toolbar, track
list on the left, piano roll with a ruler and measure grid, piano keyboard on the left, a
velocity lane at the bottom, pencil and select tools, snap-to-grid, edge-drag resize,
and the published metrics (0.1 px per tick, 16 px key height, 64 px keyboard, 32 px ruler,
480 ticks per quarter note). It is re-expressed in React Native primitives.

Nothing is copied verbatim and no Signal runtime is imported. Files adapted:
`client/geometry.ts`, `client/theme.ts`, `client/layout/*`, `client/ui.tsx`.
