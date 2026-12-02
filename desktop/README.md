# Desktop & plugin packaging

The app is already installable as a **PWA**. Open the app in Chromium and use
the install button in the address bar (or menu → “Install ACNA MICROJAM”). It
then launches in a standalone window and works offline after the first load.

## Tauri (native desktop wrapper)

Tauri produces a small native `.exe`/`.app` around the same web app.

```bash
npm create tauri-app@latest acna-desktop
# choose: vanilla / no framework, TypeScript: no
```

Then in `acna-desktop/src-tauri/tauri.conf.json`:

```json
{
  "build": {
    "frontendDist": "../../ACNA MICROJAM"
  },
  "app": {
    "windows": [{ "title": "ACNA MICROJAM", "width": 1440, "height": 900 }]
  }
}
```

Point `frontendDist` at this folder (or copy the files into the Tauri app's
dist directory). AudioWorklets work unchanged because they are served from the
app origin. Build with `npm run tauri build`.

## VST3

A native JUCE/C++ VST3 is built and installed at:

```
C:\Program Files\Common Files\VST3\ACNA MICROJAM.vst3
```

Installer and portable ZIP:

```
vst3\dist\ACNA_MICROJAM_0.1.0_Setup.exe
vst3\dist\ACNA_MICROJAM_0.1.0_portable.zip
```

Source: `vst3/`. It includes a 10-track × 16-step sequencer, the 15 voice
engines, editable synth/grain parameters, sample import, per-track sends and
the dub FX chain. Build instructions are in the main README.

AU is intentionally not built (no Mac available to test it).

The browser version remains the full-feature instrument; the native port is the
focused performance version. The next native milestone is porting the scene/song
system, modulation matrix and process sequencers into the C++ engine.
