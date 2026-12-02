# ACNA / MICROJAM

A browser-based **generative groovebox** for micro-dub, dub techno, textural ambient and IDM. It is built around one idea: **the machine writes the pattern, you steer the ecology.**

![ACNA MICROJAM interface](docs/images/microjam-web.png)

The same instrument ships as a native VST3/Standalone build under [`vst3/`](vst3/).

- **10 lanes**, each with its own loop length and clock division — polymetric and polyrhythmic
- **Procedural pattern algorithms** — euclidean, stochastic, markov, wave, sparse, drift
- **Process sequencers** — Turing machines, cellular automata and Poisson rhythms that evolve every cycle
- **Granular sample mangler** in an AudioWorklet, with per-lane sample sources, a live grain buffer, a source waveform with read positions, and per-lane density/size/spread/scatter/position/pitch/reverse/jitter
- **Clip lanes** — slice, gate, fade, loop, reverse, per-lane sample loading and a prominent IMPORT path
- **Editable tonal voices** — SUB, BASS, STAB, PAD, BLIP and SYNTH expose waveform, ADSR, hold, cutoff, resonance and detune
- **Resampling ecology** — record the master straight back into the grain bank
- **Clip lanes** — play any loaded or resampled source as a pitched one-shot
- **Dub FX bus** — ping-pong tape delay with wow/flutter, plate + modulated spring reverb, filter and saturation, with per-bus send, wet audition and return meters
- **Per-lane probability, ratchets and micro-timing**
- **Scenes + arrangement chaining**, with drag-to-reorder, enable/disable dots and explicit song sections
- **Live audio input** — feed the granular engine from a microphone or interface
- **Modulation matrix, slow tide and performance macros**
- **Autonomous evolution** — patterns rewrite themselves as their cycles close
- **MIDI clock and note out**, **MIDI-learnable macros**, **offline WAV render**, **take recording**
- **Live spectrum + grain visualizer** and a **system log**
- **Installable PWA** — runs standalone and offline after the first load
- Seeded, reproducible, saveable

---

## Run it

Requires Node 18+ (only for the static server; there are no dependencies).

```bash
npm start
# or
node serve.mjs
```

Open **http://localhost:5173**. It must be served over HTTP, not opened as a `file://` URL, because browsers only load AudioWorklet modules over HTTP(S).

### Install as an app

The app registers a service worker and a web manifest, so Chromium can install it as a standalone window (address-bar install icon, or menu → *Install ACNA MICROJAM*). After the first load it works offline. See `desktop/README.md` for Tauri notes.

---

## Native VST3 (Windows)

A native JUCE/C++ VST3 is built and installed:

```
C:\Program Files\Common Files\VST3\ACNA MICROJAM.vst3
```

### Installer

```
vst3\dist\ACNA_MICROJAM_0.1.0_Setup.exe
```

The NSIS installer writes the VST3 to `C:\Program Files\Common Files\VST3`, installs the standalone to `C:\Program Files\ACNA Audio\ACNA MICROJAM`, and adds Start-menu/Documents shortcuts and an uninstaller.

Portable ZIP (no installer, no shortcuts):

```
vst3\dist\ACNA_MICROJAM_0.1.0_portable.zip
```

Checksums are in `vst3\dist\SHA256SUMS.txt` and are regenerated with every release:

```
Get-FileHash vst3\dist\ACNA_MICROJAM_0.1.0_Setup.exe -Algorithm SHA256
Get-FileHash vst3\dist\ACNA_MICROJAM_0.1.0_portable.zip -Algorithm SHA256
```

The installer is unsigned, so Windows SmartScreen may warn. Rebuild it with NSIS after a new release:

```powershell
cd vst3\installer
makensis installer.nsi
```

Source lives in `vst3/`. Build with JUCE 8.0.6 and Visual Studio 2022 Build Tools:

```powershell
cmake -S vst3 -B vst3/build -G "Visual Studio 17 2022" -A x64 `
  -DACNA_JUCE_DIR="C:/Users/Arnold Chinaka/Documents/VST DEV/ACNA AUTOMOD/JUCE"
cmake --build vst3/build --config Release --target AcnaMicrojam_VST3
```

The target installs the VST3 automatically (`COPY_PLUGIN_AFTER_BUILD`). A standalone build is also produced with `--target AcnaMicrojam_Standalone`.

**Validation:** pluginval strictness **8** reports **SUCCESS** (audio processing, non-releasing processing, state, restoration, automation, parameters, thread safety, buses and editor).

**Native scope (v0.1):**

- 10 tracks × 64 steps, per-lane length, clock division, phase, probability and ratchets
- All nine pattern algorithms: euclid, stochastic, markov, wave, sparse, drift, Turing, cellular automaton, Poisson
- 8 scenes with per-scene chain on/off, chain recall/store (`Shift` click store, `Ctrl` click chain toggle), scene bar lengths
- 8-section song list with per-section scene and bar count, add/remove/reorder, follow mode (`SONG` button); song playback suppresses chain
- 4-slot modulation matrix: sine/triangle LFO, sample & hold, random walk and tide sources routed to 13 destinations
- Six performance macros: freeze, throw, scatter, tide, erode, bloom
- 15 sound engines (kick, sub, hat, shaker, rim, snare, bass, stab, pad, blip, synth, grain, sample, texture, click)
- Per-track gain, pan, delay send, reverb send, mute, solo, micro-timing offset and per-lane sample source (A/B)
- Editable tonal voices: waveform, ADSR, hold, cutoff, detune
- Drum editing: pitch, decay, tone, noise
- Granular engine with per-track GRAIN SEND into a 2-second live ring buffer; GRAIN source switchable between loaded sample and LIVE
- Audio input bus (sidechain or standalone input) with LIVE INPUT toggle, feeding the live grain buffer
- RESAMPLE 4 BARS records the master into bank B and assigns the selected lane to it
- Four sample banks (A–D); LOAD SAMPLE loads into the bank selected by SRC, per lane
- MIDI clock out at 24 PPQN with start/stop, plus MIDI CC macro learn for all six macros
- Tape and spring physical-model inserts on the master path
- VIS panel with live spectrum, grain particle field and a 64-event system log
- One-shot sample playback, WAV/AIFF/FLAC/MP3 import
- Dub delay, Freeverb reverb, master filter, drive
- Full state save/load including patterns, scenes, song list, macros, modulation matrix, MIDI maps and grain routing

The native VST3 now covers the browser instrument's feature list. AU is not built.

**AU is intentionally not built.**

---

## Controls

### Transport

| Control | Action |
| --- | --- |
| **Play / Space** | Start or stop |
| **BPM / SWING** | Tempo and 16th-note swing |
| **KEY / SCALE** | Root note and the scale melodic lanes draw from |
| **MASTER** | Output level |

### Generation

| Control | Action |
| --- | --- |
| **EVOLVE** | Regenerate every lane from the seed (new epoch) |
| **MUTATE** | Nudge every pattern |
| **RANDOMIZE** | New seed, algorithms and densities |
| **AUTO** | Autonomous mutation pass every 8 bars |
| **Seed field** | Any word — patterns are deterministic from it |

### The grid

- Click a cell to paint a hit; drag to paint a run.
- Click an existing hit (or right-click) to erase.
- Each row ends at its own loop length. A 12-step lane against a 32-step lane is where the drift comes from.
- The **length** control on the row's right edge cycles the loop length; right-click steps backwards.
- Select a lane to open its engine in the inspector.

### Inspector

The inspector has two tabs: **LANE** and **MOD**. The lane's name always mirrors its **SOUND** selector — the clip engine is labelled **SAMPLE** — so the grid, header and selector never disagree.

**LANE**

- **VOICE** — engine, octave, fine tune, level
- **MIX** — pan, delay send, reverb send, **grain send**
- **DRUM EDIT** (KICK, SNARE, HAT, SHAKER, RIM, CLICK) — pitch, decay, tone and noise amount
- **VOICE EDIT** (SUB, BASS, STAB, PAD, BLIP, SYNTH) — waveform (sine / triangle / saw / square / noise), attack, decay, sustain, hold, release, cutoff, resonance, detune
- **CLIP / SAMPLE** — import a file onto the lane, then start, end, gate, fade, loop, reverse
- **GRAIN** — source waveform with live read-position markers, then position, density, size, spread, scatter, pitch, reverse probability and jitter. Click the waveform to set the grain position.
- **TEST** — audition the selected lane in isolation
- **PATTERN** — algorithm, length, clock division, phase, density, mutation, probability, ratchet (1–4 hits per step), micro-timing (±40 ms), regenerate/nudge
- **Process controls** — `FLIP` for Turing, `RULE` (0–255) for cellular automata, `REFRACT` for Poisson, plus **ADVANCE** to evolve one generation by hand
- **GRAIN BANK** — choose a per-lane source: the global active sample, a specific texture, or the **live buffer**. A lane assigned to **CLIP** plays that source as a one-shot, pitched by OCTAVE and TUNE.

**MOD**

- **SOURCES** — two LFOs (rate from 1/16 bar to 8 per bar, sine/triangle/saw/square), a random walk, and a sample & hold.
- **MATRIX** — routes from any source to any destination, targeting all lanes or one lane, with bipolar depth. Add and remove routes freely.
- **TIDE** — depth of the slow structural drift.

Destinations: probability, grain size, grain position, grain pitch, grain density, timing, grain pan, delay send, reverb send, master filter, delay feedback.

### Macros

The **MACROS** module is a performance layer with six smoothed controls:

| Macro | Effect |
| --- | --- |
| **FREEZE** | Locks the grain scan position and lengthens grains |
| **THROW** | Pushes every lane into the delay and raises feedback |
| **SCATTER** | More grains, wider spread, longer grain windows |
| **TIDE** | Scales the whole matrix and drifts filter/sends over 16 bars |
| **ERODE** | Raises mutation, gates hits, darkens the filter, shortens grains |
| **BLOOM** | Opens the filter, adds reverb send and wider probability |

Macros are smoothed inside the engine, so they behave like performance gestures rather than switches. They are captured in the offline render.

### Scenes and arrangement

Eight scene slots sit above the grid.

- **Click an empty slot** to store the current state.
- **Click a filled slot** to recall it. While playing, recall lands on the next bar.
- **Alt-click / right-click** overwrites a slot.
- **CHAIN** advances to the next *enabled* scene in the chain order every **BARS** bars.
- Each filled scene has a small **chain dot** to include/exclude it, and an **order number**. **Drag a scene pad onto another** to reorder the chain; the numbers update immediately.
- **SONG** turns on the explicit song list from the SONG tab. Each section names a scene and a bar count; playback follows that list in order and loops. Song playback ignores chain dots.
- Disabled scenes are dimmed and skipped, but can still be recalled manually.

### Song tab

The inspector's **SONG** tab is the explicit arrangement list:

- **FOLLOW SONG** toggles whether the transport uses the list.
- **+ SECTION** adds `{ current scene, current bar length }`.
- Each row selects a scene (A–H), a length (1/2/4/8/16/32 bars), moves up/down, or deletes.
- The active section is highlighted while playing.
- A scene stores patterns, loop lengths, densities, algorithms, gain, pan, sends, octave, tune, probability, ratchet, timing, clock, phase, process parameters and mute. Voice assignments stay fixed so the mix keeps its identity.

### FX rack

| Module | Controls |
| --- | --- |
| **DUB DELAY** | synced division, tape on/off, wow, flutter, global send, feedback, tone, mix, **WET** audition |
| **DEEP REVERB** | plate / spring / both, global send, size, damping, mix, spring modulation, spring drive, **WET** audition |
| **TONE / DRIVE** | master filter, saturation |
| **GRAIN ENGINE** | grain level, size, spread, density, scatter window, live return meter |
| **MACROS** | freeze, throw, scatter, tide, erode, bloom |
| **MIDI OUT** | connect, port, clock, notes |

**SEND** on each bus scales every lane's send into it (0–200%). **WET** ducks the dry bus so you can hear the return on its own — click again to restore. The thin bar beside each bus title is a live return meter. If an effect seems inaudible, check the per-lane `DELAY SEND` / `VERB SEND` in the lane's MIX section and raise the bus **SEND**.

### MIDI

Click **CONNECT** to request Web MIDI access (Chromium browsers). Then:

- **CLOCK** sends 24 ppqn and start/stop with the transport.
- **NOTES** sends lane notes on MIDI channels 1–10, using the lane's scaled pitch and velocity.
- **Macro learn** — click the small dot to the left of a macro, then move any CC knob. The macro binds to that channel/CC and the dot turns mint. Move the same knob to perform.

If the browser has no Web MIDI, the panel reports it and the rest of the instrument is unaffected.

### Visualizer and log

- The strip above the grid is a scrolling **spectrogram**, with **grain particles** spawned from each granular trigger, positioned by pan.
- The inspector's **LOG** tab records transport, scenes, mutations, process generations, resamples, seed changes and MIDI mappings.

### Export and recording

- **REC** records the live master to `.webm`.
- **RENDER WAV** renders the arrangement offline and downloads a 16-bit stereo `.wav`. Choose 8/16/32/64 bars. The render is a deterministic rebuild of the whole instrument, including the granular worklet.
- **RESAMPLE 4 BARS** in the GRAIN BANK records the master back into the grain bank and makes it the active grain source. This is how the system feeds on its own output. If the transport is stopped, it starts playback first.

### Samples and grain sends

Drag audio files anywhere on the window to add them to the shared bank; resamples land there too. The toolbar **IMPORT** button loads a file straight onto the selected lane (switching it to **SAMPLE** if needed), and each GRAIN or CLIP lane can also pick its source in **GRAIN BANK → SOURCE** or use **LOAD SAMPLE → LANE**.

The GRAIN engine starts on the **STRUCK TONE** source rather than a noise texture, and its defaults are deliberately calm: position 50%, density 0.45, size 1.5×, spread 0.6×, scatter 0.6×, pitch 0, reverse 15%, jitter 0.08. The source waveform above the controls shows exactly where grains are read; the amber lines are recent read positions and the mint line is the current position. Click the waveform to move it.

Every lane has a **GRAIN SEND** in the MIX section. That audio is written into the granular worklet's **live buffer** (the last 8 seconds). Choose **LIVE BUFFER** as a GRAIN lane's source and the grains are made from the live mix of whatever you sent it — instruments, resamples, or the master itself. The GRAIN ENGINE's **LEVEL** controls grain output; its meter shows the return.

On the GRAIN lane, **ENABLE LIVE INPUT** opens the microphone / audio interface into the same live buffer. Use **LIVE BUFFER** as the source to granularize incoming audio.

### Editable voices

SUB, BASS, STAB, PAD, BLIP and SYNTH all expose a **VOICE EDIT** section: waveform, attack, decay, sustain, hold, release, cutoff, resonance and detune. The presets give each voice its starting character; every value is editable. Drum voices (kick, snare, hats, shaker, rim, click) stay curated for now.

### System log

The inspector's **LOG** tab records what the instrument is doing: transport changes, scene stores/recalls/chains, auto-evolve passes, process-lane generations, resamples, seed changes and project loads. It is both a diagnostic and a performance trace.

---

## How the generative part works

Patterns are a pure function of `seed + epoch + lane index + algorithm + density`, using a seeded `mulberry32` PRNG (`js/rng.js`). The same seed always rebuilds the same ecology.

| Algorithm | Character |
| --- | --- |
| `euclid` | Evenly distributed pulses — the backbone of dub and minimal |
| `stochastic` | Weighted random hits, downbeats favoured |
| `markov` | Busy/rest state machine — phrases that breathe |
| `wave` | Sine-shaped density envelopes — swells and droughts |
| `sparse` | Euclid with holes and ghost notes |
| `drift` | Euclid whose hits wander over time |
| `turing` | A looping bit register that rotates and flips — endless melodic drift |
| `ca` | A one-dimensional cellular automaton (Wolfram rule) generating the row |
| `poisson` | Event-based triggers with a refractory gap — natural, non-gridded density |

**Process sequencers** (`turing`, `ca`, `poisson`) do not sit still: at the end of every lane cycle the engine advances them, so the row is a living system rather than a stored pattern. `FLIP` sets the Turing bit-error rate, `RULE` selects the automaton's behaviour, and `REFRACT` sets the minimum gap between Poisson hits. **ADVANCE** steps a process lane once while stopped so you can dial it in.

Melodic lanes generate a **scale-degree walk**, so notes move around the scale instead of repeating one pitch. Process lanes refresh their note assignment as steps open and close.

**Clock and phase** give each lane its own timebase. A lane with clock `1` runs on 16ths, `2` on 8ths, `3` as an 8th-note triplet against the bar, `4` on quarters, and so on; phase shifts where that grid lands. Combined with per-lane loop lengths, lanes drift in and out of alignment indefinitely.

At runtime a lane mutates when its own loop closes (probability = `MUTATION`). **PROBABILITY** gates individual hits; **RATCHET** repeats a hit 1–4 times inside its step; **TIMING** shifts it by a few milliseconds. **AUTO** adds a slower, system-wide mutation pass every 128 steps.

On top of that, the **modulation matrix** continuously perturbs the system: LFOs, a random walk, sample & hold and a slow tide feed probability, grain parameters, timing, sends, filter and delay feedback. The result is that no two bars are identical even before mutation runs, and the macros let you push the whole ecology in a direction while it moves.

---

## Architecture

```
index.html
manifest.json
sw.js
css/main.css
icons/icon.svg
vst3/                      ← native JUCE VST3 project
desktop/README.md          ← Tauri packaging notes
worklets/
  granular-processor.js   ← grain scheduling + windowed playback (AudioWorklet)
  capture-processor.js    ← master ring buffer for resampling (AudioWorklet)
js/
  main.js                 ← boot
  rng.js                  ← seeded PRNG + seed words
  music.js                ← scales, euclid, pattern/note generators
  project.js              ← lane model, scenes, defaults, save/load
  engine.js               ← transport, lookahead scheduler, routing, scenes, recording
  voices.js               ← synthesized drum / bass / stab / pad voices
  fx.js                   ← ping-pong delay, plate + spring reverb, master chain
  granular.js             ← worklet front-end + procedural texture bank
  capture.js              ← master capture front-end (resampling)
  midi.js                 ← MIDI clock and note output
  mod.js                  ← modulation sources, routing, tide
  render.js               ← offline render + WAV encoder
  ui.js                   ← grid, scenes, inspector, FX rack, scope, playhead
serve.mjs                 ← dependency-free static server
```

**Signal flow**

```
voice / grain ─▶ lane input ─▶ stereo panner ─┬─▶ dry ─────────────────┐
                                              ├─▶ send A ─▶ delay ─────┤
                                              └─▶ send B ─▶ reverb ────┤
                                                                       ▼
                                                     sum ─▶ filter ─▶ drive ─▶ compressor ─▶ master ─▶ capture ─▶ out
```

**Scheduling** uses a 120 ms lookahead window. Steps are scheduled against `AudioContext.currentTime`, with swing applied against each lane's own clock. Each lane reads its own clock/phase position modulo its loop length, which produces the polymetric and polyrhythmic drift. Scene changes are applied on bar lines so recalls never cut a step in half.

**Granular** triggers post a note to the worklet; it scatters N Hann-windowed grains around a random position with per-grain pitch, pan and reverse probability, then renders them with linear interpolation.

**Capture** sits after the master bus, passing audio through while writing into a ring buffer. Resampling returns the last N seconds as stereo buffers, which are registered in the granular bank like any other source.

**Offline render** builds a second copy of the whole graph in an `OfflineAudioContext`. Grain events are computed ahead of time and handed to the worklet through `processorOptions`, because port messages are not reliable during an offline render. The modulation engine and macro positions are folded into the render, so the exported file keeps the drifting character of the live system.

---

## Extending it

- **New voice** — add a case in `VoiceKit.trigger` (`js/voices.js`) and a name to `SOUNDS` (`js/project.js`).
- **New algorithm** — add a branch in `generateSteps` (`js/music.js`); the button appears automatically from `ALGORITHMS`.
- **New FX** — add a node chain in `js/fx.js`, expose setters, and add a module in `UI.renderFX`.
- **New generative rule** — hook into `Engine._scheduleStep` or `_autoEvolve`.
- **New scene behaviour** — see `captureScene` / `applyScene` in `js/project.js`.

### Still open

- AU is intentionally out of scope (no Mac available to test)
- Resampled bank B audio lives in the session but is not embedded in the plugin state; reload the source file for banks A/C/D

---

Built as a focused vertical slice: generative sequencing, granular texture and dub processing, with arrangement, sync and rendering around it.
