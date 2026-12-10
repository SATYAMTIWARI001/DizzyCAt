# PixelPaw

> **Important — Desktop Electron App Only:** PixelPaw renders a floating, transparent, click-through 3D cat over your entire OS desktop (`Electron` + `Three.js`). **AI Studio and standard web browsers cannot display the floating desktop cat.** To run PixelPaw, clone or download this repository and launch it locally with **`npm install && npm start`** (or **`npm run test:cat`** to open only the cat window with DevTools).

**PixelPaw** is a 100% offline, cross-platform (macOS, Windows, Linux) 3D desktop companion. No backend, no cloud sync, no accounts, and no API keys. Your preferences stay in a local JSON file on your computer.

---

## Default Behavior

- **Cat-First Startup**: Launching `npm start` shows **only the 3D cat** floating over your desktop and fullscreen apps—no control panel, no window chrome, and no Dock/taskbar clutter.
- **Click-Through Transparent Window**: Clicks on transparent pixels pass straight through to the apps underneath (`setIgnoreMouseEvents(true, { forward: true })`). Only the cat and its bubbles receive clicks.
- **5-Tap Settings**: Click/tap the cat **5 times within 2 seconds** (excluding drags) to open or hide the **PixelPaw Settings** window. On the 3rd tap, the cat hints `"2 more taps..."`. Fewer taps trigger a happy purr/hop.
- **Guaranteed Procedural Cat + Optional `.glb` Models**: The cat renders immediately from procedural low-poly Three.js geometry (body, head, ears, 4-segment tail, whiskers, closing eyelids). Optional `.glb` models in `assets/models/` load in the background without blocking startup.
- **Single-Screen Settings & Minimal Tray**: Settings provides pet size, fur color, outfits (hat, bow tie, glasses, scarf), roaming on/off, offline voice on/off (OFF by default), quick timers, and a **Quit PixelPaw** button, with extra options tucked under a collapsed **Advanced** section. The menu-bar/tray icon contains **Open Settings** and **Quit**.

---

## Quick Start

```bash
git clone https://github.com/your-username/pixelpaw.git
cd pixelpaw
npm install
npm start
```

### Diagnostic & Optional Commands

- **`npm run test:cat`** — Opens only the floating cat overlay with DevTools detached and logs WebGL & scene lifecycle stages (`renderer created`, `scene created`, `model added`, `first frame drawn`).
- **`npm run test:overlay`** — Minimal transparent click-through window sanity test.
- **`npm run setup`** — Optional one-time (~40 MB) offline Vosk speech model download (`en-us`, `en-in`, or `hi`). You can also click **Download voice model** inside Settings whenever you choose to turn voice on.
- **`npm test`** — Runs automated unit tests (5-tap counter, procedural cat geometry & animation, store defaults, offline intent parser, and safety checks).

> **Linux Transparency Note:** Transparent overlays require a compositing window manager (GNOME/Mutter, KDE/KWin, Picom, etc.). If you see a black box behind the pet on certain Linux GPU drivers, run:
> ```bash
> npm start -- --disable-gpu
> ```

---

## Controls

| Action | Result |
| --- | --- |
| **Tap cat 5 times** (within 2s) | Open / hide **PixelPaw Settings** (`"2 more taps..."` hint on tap 3) |
| **Tap cat 1–4 times** | Happy hop, purr sound, and floating hearts |
| **Double-click cat** | Shows current local time & date bubble |
| **Drag cat** | Pick up and move anywhere on screen |
| **Right-click cat** | Mini quick menu (5m/10m/25m Timer, Command/Event, Settings, Hide, Quit) |
| **`Cmd/Ctrl + Shift + P`** | Toggle **PixelPaw Settings** |

---

## Optional Offline Voice & Extra Features

- **100% Offline Voice Control** (OFF by default, see [docs/VOICE.md](./docs/VOICE.md)): Uses `vosk-browser` (WebAssembly) locally in RAM plus OS-native speech synthesis. If no model is downloaded yet, Settings offers a one-click **Download voice model** button rather than failing.
- **Timers & `.ics` Calendar**: Start `5m`, `10m`, or `25m` timers from Settings or the cat's right-click menu, or open **Advanced -> Calendar** to add natural-language events (`"Meeting tomorrow 3pm"`) exported as local `.ics` files.
- **Custom `.glb` Drop-In**: Place a rigged `.glb` file in `assets/models/` and map its bones/clips in `assets/models/pets.json`. If loading fails, PixelPaw falls back cleanly to the procedural 3D cat.

---

## Project Structure

```text
pixelpaw/
├── main/                  # Electron main process (windows, IPC, store, tray, timers, calendar, voice/)
├── preload/               # Context-isolated preload bridges (overlay, panel, voice-worker)
├── overlay/               # Transparent cat overlay, procedural low-poly 3D cat, animations, outfits, roam, 5-tap
├── panel/                 # Single-screen PixelPaw Settings window + live 3D preview & collapsed Advanced
├── renderer/voice/        # AudioWorklet mic capture, offline Vosk recognizer, worker host
├── assets/
│   ├── models/            # Optional cat.glb, dog.glb, bird.glb + pets.json + vosk/ (git-ignored)
│   ├── outfits/           # Optional custom .glb accessory drop-ins
│   ├── sounds/            # Local WAV sound effects (meow, purr, chime, alert)
│   └── icons/             # App & menu-bar tray icons
├── docs/                  # Offline voice setup, permissions, and safety documentation (VOICE.md)
├── tests/                 # Automated Node unit tests (core, cat 3D, intent-parser, safety)
├── scripts/               # test-cat.js, verify.js, download-models.js, test-overlay.js, dev.js
├── CREDITS.md
└── LICENSE (MIT)
```

## Packaging Installers (Optional)

```bash
npm run dist
```

Builds native installers via `electron-builder` into `dist/` (`.dmg`/`.zip` on macOS, `.exe` NSIS/portable on Windows, `.AppImage`/`.deb` on Linux).

## License

MIT License — see [LICENSE](./LICENSE) and [CREDITS.md](./CREDITS.md).
