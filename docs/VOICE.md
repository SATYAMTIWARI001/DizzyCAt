# PixelPaw Offline Voice Assistant & Laptop Control

PixelPaw's voice engine works **100% offline** after `npm install` and a one-time speech model download. No audio ever leaves your computer, no cloud APIs are called, and no API keys or accounts are needed.

---

## Architecture Overview

- **Speech-to-Text (`vosk-browser` WASM)**: Runs inside a hidden lightweight Electron worker window (`renderer/voice/worker-host.html`) so your 3D desktop pet stays smooth at 30–60 FPS.
- **Audio Capture (`AudioWorklet`)**: Uses `getUserMedia` with echo cancellation, noise suppression, and auto gain control enabled, downsampling microphone audio to 16 kHz mono PCM in RAM (`renderer/voice/audio-worklet.js`).
- **Two-Stage Wake Word**:
  1. In **Wake Word** mode (default `"hey pixel"`), Vosk runs with a tiny restricted grammar (`[wakePhrase, "[unk]"]`) for minimal CPU usage.
  2. When triggered, PixelPaw plays a soft chime, perks the pet's ears, and opens a full-vocabulary command window (auto-closing after **8 seconds** or **1.2 seconds** of silence).
- **Offline OS Text-to-Speech (`main/voice/tts.js`)**:
  - **macOS**: Native `say` CLI (`say -v '?'` lists voices).
  - **Windows 10/11**: Built-in PowerShell `System.Speech.Synthesis` invoked via `-EncodedCommand` (UTF-16LE Base64, zero shell string interpolation).
  - **Ubuntu / Linux**: `espeak-ng`, `espeak`, or `spd-say`.
- **Rule-Based Intent Parser & Safety Layer**:
  - Every voice transcript and Command Box entry passes through `main/voice/intent-parser.js` and `main/voice/safety.js`.
  - No arbitrary shell strings are ever executed; every action uses `execFile`/`spawn` with explicit argument arrays (`shell: false`) against an allowlisted command registry.
  - Installed apps are scanned locally (`main/voice/app-index.js`) with fuzzy matching.

---

## One-Time Setup

Download the default English US offline model (~40 MB) from the CLI:

```bash
npm run setup
```

Or specify a different model:

```bash
node scripts/download-models.js en-in   # Indian English (~36 MB)
node scripts/download-models.js hi      # Hindi (~42 MB)
```

Or click **Download Model** inside the Control Panel's **Voice** tab (with a live progress bar). Models are stored locally in `assets/models/vosk/` (git-ignored).

---

## Listening Modes & Shortcuts

| Mode / Shortcut | Behavior |
| --- | --- |
| **Wake Word** (default) | Say `"hey pixel"` -> chime -> speak command |
| **Push-to-Talk** | Press `Cmd/Ctrl + Shift + Space` to speak |
| **Always Listening** | Continuous recognition (displays privacy notice; audio remains in RAM) |
| **Voice Off** | Worker window unloaded; 0% mic/CPU usage |
| **Panic Mute** | `Cmd/Ctrl + Shift + M` or Tray -> *Mute Microphone* |

---

## Safety Tiers & Confirmations

- **LOW** (Executes immediately): Time, date, timers, reminders, calendar agenda, pet size/outfits/fur/animations, opening allowlisted apps & folders, volume/brightness/media keys, system info (battery, storage, IP/Wi-Fi).
- **MEDIUM** (Announces first; optionally confirms): Closing apps, opening websites/searches, taking screenshots, deleting last calendar event, locking screen, running custom macros.
- **HIGH** (ALWAYS asks `"Yes"` / `"No"` with 10-second timeout): Force-quitting an app, sleeping the computer, restarting, shutting down.

---

## OS Permissions & Optional Tools

### macOS
- **Microphone**: Prompted automatically on first use (configured via `NSMicrophoneUsageDescription` in `package.json`).
- **Automation / Apple Events**: Prompted when controlling volume, closing apps, or sending media keys.
- **Accessibility**: Required for global window minimize/maximize/Alt-Tab actions.
- **Screen Recording**: Required for silent full-screen screenshots (`screencapture`).
- Deep-link buttons for all four panes are included in the Control Panel **Voice** tab.

### Windows 10/11
- Enable **Microphone access** under *Settings -> Privacy & security -> Microphone*.
- Uses built-in PowerShell + `.NET` `System.Speech`, `SendKeys`, `System.Windows.Forms`, and WMI brightness (`WmiMonitorBrightnessMethods`). No extra software required.

### Ubuntu / Linux
Install optional lightweight CLI utilities depending on your desktop environment:

```bash
sudo apt install espeak-ng pulseaudio-utils playerctl wmctrl xdotool brightnessctl scrot
```

(Any missing tool degrades gracefully with a clear spoken/bubble explanation.)

---

## Testing & Debugging

- **Run unit & safety tests**:
  ```bash
  npm test
  ```
- **Interactive Voice Debug Window** (test live mic transcripts or type test commands without speaking):
  ```bash
  npm run test:voice
  ```
- **Optional `whisper.cpp` Dictation Flag**: Enable in the **Voice** tab to route `"dictate ..."` phrases cleanly; by default uses the offline Vosk recognizer with zero native compilation required.
