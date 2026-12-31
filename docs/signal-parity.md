# Signal parity

Compared with `ryohey/signal` at `5766e521adaab8ec1944695d8e1f6fb8a2a4019a` (MIT), from its source and
`feature-map/`. Files are under Signal's `app/src/`. "Before" is version 0.1.0 of this add-on.
"Present" means built, not that every row was tried by hand; see [Not tested](#not-tested).

| | Present | Partial | Missing |
| --- | --- | --- | --- |
| Before | 14 | 14 | 84 |
| After | 93 | 4 | 15 |

## Open decisions

- **Signal's hosted services** (accounts, cloud songs, sharing): no backend was built.
- **SoundFont**: Signal's `A320U.sf2` is GPL v2, so it is not bundled. The built-in synthesizer is the default and
  a user can add their own `.sf2`. Bundling a default sound bank needs a choice and a licence check.
- **MP3 export**: needs an MP3 encoder such as lamejs (LGPL).
- **Phone apps**: native iOS and Android have no Web Audio, file picker or Web MIDI, so the panel edits there but
  does not play, open or save files. Phone-width web browsers do all of these.

## Not tested

- Real MIDI hardware and Bluetooth MIDI (Web MIDI was exercised with a stand-in device).
- A large third-party SoundFont, and audio by ear.
- A native phone or tablet app, a real touch screen, Firefox and Safari.
- The agent tools driven by a live agent (the operations behind them have unit tests).


## Piano roll

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Draw a note | `features/piano-roll/gestures/useCreateNoteGesture.ts` | present | present |  |
| Move notes | `features/piano-roll/gestures/useMoveSelectionGesture.ts` | present | present |  |
| Change note length (either edge, whole selection) | `features/piano-roll/gestures/useDragNoteEdgeGesture.ts` | present | present |  |
| Delete notes (key, right click) | `features/piano-roll/gestures/usePencilGesture.ts` | partial | present |  |
| Select notes (box, add/remove, all, previous/next) | `features/piano-roll/gestures/useSelectionGesture.ts` | partial | present |  |
| Cut, copy, paste notes | `features/piano-roll/hooks/usePianoNotesKeyboardShortcut.tsx` | missing | present |  |
| Duplicate notes | `features/piano-roll/hooks/usePianoNotesKeyboardShortcut.tsx` | missing | present |  |
| Transpose (dialog, octave, arrows) | `features/piano-roll/components/dialogs/PianoRollTransposeDialog.tsx` | missing | present |  |
| Quantize selection | `features/piano-roll/hooks/usePianoNotesKeyboardShortcut.tsx` | missing | present |  |
| Humanize selection | `features/piano-roll/components/dialogs/PianoRollHumanizeDialog.tsx` | missing | present |  |
| Velocity dialog (set, add, multiply) | `features/piano-roll/components/dialogs/PianoRollVelocityDialog.tsx` | missing | present |  |
| Hear a pitch from the piano keys | `features/piano-roll/hooks/usePianoKeys.tsx` | missing | present |  |
| Select all notes of a pitch | `features/piano-roll/components/menus/PianoKeysContextMenu.tsx` | missing | present |  |
| Show the notes of a scale | `features/piano-roll/components/dialogs/KeySignatureDialog.tsx` | missing | present |  |
| Note names on notes | `features/piano-roll/components/canvas/NoteLabels.tsx` | missing | present |  |
| Note colour follows velocity and track | `features/piano-roll/hooks/useNoteColor.ts` | present | present |  |
| Grid and snap (triplet, dotted, other, off) | `components/Toolbar/QuantizeSelector/QuantizeSelector.tsx` | partial | present |  |
| Scroll and zoom (time, pitch, wheel, pinch, keys) | `features/piano-roll/hooks/usePianoRollKeyboardShortcut.tsx` | partial | present |  |
| Pencil, selection and hand tools | `components/Toolbar/ToolSelector.tsx` | partial | present |  |

## Instruments

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Instrument browser with GM names and categories | `features/instrument-browser/components/InstrumentBrowser.tsx` | partial | present |  |
| Drum kits and rhythm track | `features/instrument-browser/hooks/useInstrumentBrowser.ts` | partial | present |  |
| Bank select (MSB / LSB) | `features/instrument-browser/hooks/useShowBank.ts` | missing | present | Two number fields instead of bank lists |
| Instrument change in the middle of a song | `features/piano-roll/components/InstrumentLane.tsx` | missing | present |  |
| Track volume and pan | `features/piano-roll/components/toolbar/VolumeSlider.tsx` | present | present |  |

## Control pane

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Choose and configure lanes (any controller) | `features/control-pane/components/dialogs/ControlSettingDialog.tsx` | missing | present |  |
| Velocity lane (drag and paint) | `features/control-pane/gestures/useVelocityPaintGesture.ts` | present | present |  |
| Pitch bend, volume, pan, expression, hold pedal, modulation lanes | `features/control-pane/components/ControlPane.tsx` | missing | present |  |
| Draw events with the pencil | `features/control-pane/gestures/usePencilGesture.ts` | missing | present |  |
| Lines and curves | `features/control-pane/gestures/useCurveGesture.ts` | missing | present |  |
| Select and move events | `features/control-pane/gestures/useDragSelectionGesture.ts` | missing | present |  |
| Cut, copy, paste, duplicate events | `features/control-pane/hooks/useControlPaneKeyboardShortcut.tsx` | missing | present |  |
| Delete events | `features/control-pane/hooks/useControlSelection.tsx` | missing | present |  |
| Set an exact value | `features/control-pane/components/dialogs/ControlEventValueDialog.tsx` | missing | present |  |
| Lyrics | `features/control-pane/components/LyricsControl/LyricsControl.tsx` | missing | present |  |

## Tracks

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Select, add, delete, rename | `features/track-list/components/TrackList.tsx` | present | present |  |
| Duplicate | `features/arrange/hooks/useDuplicateTrack.ts` | missing | present |  |
| MIDI channel | `features/track-list/components/TrackDialog.tsx` | missing | present |  |
| Track colour | `components/ColorPicker/ColorPicker.tsx` | missing | present |  |
| Reorder | `features/track-list/hooks/useMoveTrack.ts` | missing | present | Move up / Move down instead of dragging |
| Mute and solo | `trackMute/TrackMute.ts` | present | present |  |
| Ghost notes of other tracks (per track, all) | `hooks/useToggleGhostTrack.ts` | partial | present |  |
| MIDI input light | `features/track-list/hooks/useMIDIActivity.ts` | missing | present |  |

## Event list

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Edit an event as numbers | `features/event-list/components/EventListRow.tsx` | missing | present |  |
| Add an event | `features/event-list/components/AddEventMenu.tsx` | missing | present |  |
| Cut, copy, paste events | `features/event-list/hooks/useEventListActions.ts` | missing | present |  |
| Delete events | `features/event-list/hooks/useEventListActions.ts` | missing | present |  |

## Arrange view

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Select a range across tracks | `features/arrange/hooks/useCreateSelectionGesture.ts` | missing | present |  |
| Move a selection | `features/arrange/hooks/useMoveSelectionGesture.ts` | missing | present |  |
| Cut, copy, paste | `features/arrange/hooks/useArrangeEditor.tsx` | missing | present |  |
| Duplicate | `features/arrange/hooks/useArrangeViewKeyboardShortcut.tsx` | missing | present |  |
| Delete | `features/arrange/hooks/useArrangeViewKeyboardShortcut.tsx` | missing | present |  |
| Transpose | `features/arrange/components/ArrangeTransposeDialog.tsx` | missing | present |  |
| Quantize | `features/arrange/hooks/useArrangeNoteTransform.ts` | missing | present |  |
| Humanize | `features/arrange/components/ArrangeHumanizeDialog.tsx` | missing | present |  |
| Velocity | `features/arrange/components/ArrangeVelocityDialog.tsx` | missing | present |  |
| Add, duplicate, delete tracks | `features/arrange/components/ArrangeToolbar.tsx` | missing | present |  |
| Open a track in the piano roll | `features/arrange/components/ArrangeView.tsx` | missing | present |  |
| Track and selection colours | `features/arrange/components/canvas/Notes.tsx` | missing | present |  |
| Scroll and zoom | `features/arrange/hooks/useTrackScroll.tsx` | missing | present |  |

## Tempo and time

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Set the tempo | `features/transport-panel/components/TempoForm.tsx` | present | present |  |
| Tempo graph: draw, lines, curves | `features/tempo-editor/hooks/usePencilGesture.ts` | missing | present |  |
| Select and move tempo points | `features/tempo-editor/hooks/useDragSelectionGesture.ts` | missing | present |  |
| Cut, copy, paste, duplicate tempo points | `features/tempo-editor/hooks/useTempoEditorKeyboardShortcut.tsx` | missing | present |  |
| Delete tempo points | `features/tempo-editor/hooks/useTempoEditorKeyboardShortcut.tsx` | missing | present |  |
| Tempo screen scroll and zoom | `features/tempo-editor/hooks/useDragScrollGesture.ts` | missing | present |  |
| Time signatures: add, change, move, remove | `features/ruler/components/TimeSignatureDialog.tsx` | partial | present |  |
| Fill or delete an incomplete bar | `features/ruler/hooks/useIncompleteMeasures.ts` | missing | present |  |
| Insert and delete time | `features/ruler/components/InsertTimeDialog.tsx` | missing | present |  |
| Undo and redo | `hooks/useHistory.tsx` | present | present |  |

## Playback and recording

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Play and pause | `features/transport-panel/components/TransportPanel.tsx` | partial | present |  |
| Stop | `actions/player.ts` | present | present |  |
| Skip by a bar | `actions/player.ts` | missing | present |  |
| Move the playback position from the ruler | `features/ruler/components/PianoRuler.tsx` | present | present |  |
| Loop | `features/ruler/hooks/useSetLoop.ts` | missing | present |  |
| Metronome | `features/transport-panel/hooks/useIsMetronomeEnabled.ts` | missing | present |  |
| Auto scroll | `components/Toolbar/AutoScrollButton.tsx` | missing | present |  |
| Record from a MIDI keyboard | `services/MIDIRecorder.ts` | missing | present |  |
| Vertical view (falling notes) | `features/vertical-view/components/VerticalView.tsx` | missing | present |  |
| Scrub in the vertical view | `features/vertical-view/hooks/useScrub.ts` | missing | present |  |

## Files

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| New song | `actions/file.ts` | missing | present |  |
| Open a MIDI file (menu, drag and drop) | `components/RootView/DropZone.tsx` | missing | present |  |
| Save | `hooks/useSongFile.ts` | partial | present | The song is also stored by the host after every edit |
| Download as MIDI | `midi/downloadSongAsMidi.ts` | missing | present |  |
| Export audio | `features/export/lib/encodeAudio.ts` | missing | partial | WAV only; MP3 not built |
| Restore work after a crash | `services/AutoSaveService.ts` | present | present | The host stores every edit |

## Settings

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Language (six) | `localize/localization.ts` | missing | present | Some labels this add-on introduced are English only |
| Theme | `components/Theme/GlobalCSS.tsx` | partial | partial | Follows the Amble theme; no own chooser |
| Show note names | `features/setting/components/GeneralSettingsView.tsx` | missing | present |  |
| Choose MIDI inputs and outputs, routing | `features/midi-device/components/MIDIDeviceView.tsx` | missing | present |  |
| Bluetooth MIDI keyboard | `features/midi-device/hooks/useBLEMIDIDevice.ts` | missing | present |  |
| Add and choose SoundFonts | `features/soundfont/components/SoundFontSettingView.tsx` | missing | partial | .sf2 only (no sf3 or DLS), none bundled |
| Effects and synthesizer settings | `features/synthesizer/components/SynthesizerSettingsDialog.tsx` | missing | partial | Master, reverb, chorus, delay, voice limit; no XG variation, interpolation or sample rate |

## Application

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Switch screens | `components/Navigation/Navigation.tsx` | missing | present |  |
| Keyboard shortcuts | `hooks/useGlobalKeyboardShortcut.tsx` | partial | present |  |
| Help | `components/Help/HelpDialog.tsx` | missing | present |  |
| Narrow screens and touch | `components/Compact/CompactBar.tsx` | partial | present | Own compact layout |
| Works without WebGL 2 | `components/DrawCanvas.tsx` | present | present | No WebGL used |

## Signal's hosted services (needs the owner)

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Sign in and out | `components/SignInDialog/SignInDialog.tsx` | missing | missing |  |
| Save, rename, copy a cloud song | `features/cloud-file/hooks/useCloudFile.tsx` | missing | missing |  |
| Open a cloud song, version history | `features/cloud-file/components/CloudFileDialog.tsx` | missing | missing |  |
| Open a song from an address | `features/cloud-file/hooks/useOpenSongFromUrl.ts` | missing | missing |  |
| Delete a cloud song | `features/cloud-file/hooks/cloudSong.ts` | missing | missing |  |
| Import and export while signed in | `components/Navigation/CloudFileMenu.tsx` | missing | missing |  |
| Publish and share a song | `components/PublishDialog/PublishDialog.tsx` | missing | missing |  |
| Profile and account deletion | `components/UserSettingsDialog/UserSettingsDialog.tsx` | missing | missing |  |

## Signal's desktop app (belongs to the Amble app, not to a plugin)

| Feature | Signal file | Before | After | Note |
| --- | --- | --- | --- | --- |
| Native file menu and dialogs | `hooks/useElectronSongFile.ts` | missing | missing |  |
| Native edit menu | `hooks/useElectronMenu.ts` | missing | missing |  |
| Cloud from the native menu | `components/App/ElectronCallbackHandler.tsx` | missing | missing |  |
| SoundFont folders | `features/soundfont/components/SoundFontScanPathList.tsx` | missing | missing |  |
| Open a MIDI file from the file manager | `hooks/useElectronSongFile.ts` | missing | missing |  |
| Window close and unsaved-changes prompt | `components/OnBeforeUnload/OnBeforeUnload.tsx` | missing | missing |  |
| Update notice | `components/App/DesktopUpdateNotice.tsx` | missing | missing |  |
