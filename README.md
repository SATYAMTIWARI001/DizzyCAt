# PixelPaw

A cozy, lightweight, cross-platform **3D desktop pet companion** built with Electron and Three.js. Runs **100% locally** with zero backend, zero accounts, and zero API keys.

![PixelPaw Demo](./assets/demo-placeholder.gif)
<!-- Replace ./assets/demo-placeholder.gif with a screen recording of PixelPaw on your desktop -->

---

## Features

- **Procedural 3D Pets (No External Model Licensing Issues)**
  - **Cat (Mochi)**, **Dog (Biscuit)**, and **Bird (Pip)** crafted from toon-shaded Three.js primitives with warm/cool lighting and a crisp rim light.
  - Drop-in support for custom `.glb` models via `assets/models/pets.config.json`.
- **Expressive State Machine (Capped at 30 FPS)**
  - **Idle**: Breathing, tail wag / ear twitch / wing flutter, automatic blinking, and smooth cursor look-at.
  - **Sleep**: Curls down after 2 minutes of inactivity with floating `Zzz` particles.
  - **Happy**: Single-click for a joyful bounce and floating heart particles.
  - **Walk**: Gently strolls along the bottom edge of your screen.
  - **Alert**: Shake/hop animation + rim pulse when a timer or calendar reminder fires.
  - Pauses rendering automatically when hidden to minimize CPU/GPU usage.
- **Frameless, Click-Through Desktop Window**
  - `300×350` transparent always-on-top window visible across all workspaces (including over macOS fullscreen spaces).
  - Click-through on transparent pixels; captures mouse events only on the pet and UI bubbles.
  - Draggable anywhere on screen, with last position and pet saved locally in JSON (`app.getPath('userData')`).
- **Local Time & Hourly Chime**
  - Double-click the pet or run `time` in the command box for local time & date.
  - Optional hourly chime in Settings.
- **Timers & Pomodoro**
  - Right-click the pet for quick presets (`5m`, `10m`, `25m` Pomodoro) or enter custom durations (`10m`, `1h30m`, `45s tea`).
  - Supports multiple simultaneous named countdown timers with native OS notifications and procedural Web Audio chimes.
- **Natural-Language Calendar & `.ics` Export**
  - Quick-add events like `"Meeting tomorrow 3pm"` or `"Dentist 15 Jan 10:30"` powered locally by `chrono-node`.
  - Saves events locally in JSON, generates a standards-compliant RFC 5545 `.ics` file (with a 10-minute `VALARM`), and opens it in your OS default calendar app (macOS Calendar, Outlook, etc.).
  - Reminds you **10 minutes before** and **at event time**. Type `agenda` or `today` to see today's schedule.
- **Command Box & Global Shortcut**
  - Press `Cmd+Shift+P` (macOS) or `Ctrl+Shift+P` (Windows/Linux) anywhere to focus the command box.
  - Commands: `time`, `timer 5m [name]`, `add <event>`, `remind <event>`, `agenda`, `pet <cat|dog|bird>`, `sleep`, `wake`, `settings`, `help`.

---

## Install & Run

Requires **Node.js 20+** and **npm**.

```bash
git clone https://github.com/your-username/pixelpaw.git
cd pixelpaw
npm install
npm start
```

### OS-Specific Notes

- **macOS (Apple Silicon & Intel)**
  - Floats over all Spaces and fullscreen apps (`setAlwaysOnTop(true, 'screen-saver')` + `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`) with `app.dock.hide()` and `focusable: false` so it never steals keyboard focus.
  - On first launch, macOS may ask for Notification permission.
  - For Apple Silicon packaging, `npm run dist` builds arm64 `.dmg` and `.zip` targets.
- **Windows 10 / 11**
  - Uses `'screen-saver'` always-on-top level, `skipTaskbar: true`, and GPU-accelerated alpha transparency. Single-click the tray icon to show/hide, right-click for the menu.
  - Supports **Start at Login** via Settings or the tray menu.
- **Ubuntu / Linux**
  - Requires an active desktop compositor (Mutter/GNOME, KWin/KDE, or Picom) for transparent windows, and launches with `--enable-transparent-visuals`.
  - If the transparent window renders with a black background on your GPU driver, run with the software fallback flags:
    ```bash
    npm start -- --enable-transparent-visuals --disable-gpu
    ```
  - Tray icons on Ubuntu GNOME require the **AppIndicator and KStatusNotifierItem Support** extension (`gnome-shell-extension-appindicator`).

### Development & Browser Preview

```bash
# Launch Electron with DevTools attached (desktop OS)
npm run dev

# Or preview the 3D pet and UI directly in a web browser on http://localhost:3000
node scripts/dev.js --web
```

---

## Packaging (`npm run dist`)

Create distributable installers using `electron-builder`:

```bash
npm run dist
```

Outputs are written to `dist/`:
- **macOS**: `.dmg`, `.zip`
- **Windows**: `.exe` (NSIS installer & portable)
- **Linux**: `.AppImage`, `.deb`

---

## Adding Custom 3D Pets (`.glb`)

1. Copy your `.glb` file into `assets/models/` (for example, `assets/models/fox.glb`).
2. Register it in `assets/models/pets.config.json`:

```json
{
  "customPets": [
    {
      "id": "fox",
      "label": "Fox",
      "glb": "fox.glb",
      "scale": 1.0,
      "yOffset": 0
    }
  ]
}
```

3. Restart PixelPaw and select your pet from the tray menu, Settings, or via `pet fox` in the command box.

---

## Project Structure

```text
pixelpaw/
├── main.js                 # Electron main process, tray, IPC, chrono-node, .ics & reminders
├── preload.js              # contextBridge API (contextIsolation: true, nodeIntegration: false)
├── package.json            # Dependencies, npm scripts (start, dev, dist), electron-builder config
├── LICENSE                 # MIT License
├── README.md
├── assets/
│   ├── icon.png            # App icon (256x256)
│   ├── tray-icon.png       # Windows / Linux tray icon
│   ├── tray-iconTemplate.png
│   ├── tray-iconTemplate@2x.png
│   └── models/
│       ├── pets.config.json # Custom .glb pet registry
│       └── README.md
├── renderer/
│   ├── index.html          # Strict CSP shell + UI markup
│   ├── pet.js              # Three.js procedural Cat/Dog/Bird + GLTFLoader + state machine
│   ├── ui.js               # Speech bubbles, multi-timers, command router, Web Audio SFX
│   └── styles.css          # OS-adaptive light/dark theme styles
└── scripts/
    ├── dev.js              # Electron dev launcher / headless web preview server
    ├── generate-icons.js   # Procedural PNG icon generator
    └── verify.js           # Syntax, asset, and CSP hash verification
```

---

## Roadmap

- **More Pets**: Red panda, axolotl, and pixel dragon with unique idle animations.
- **Local Weather**: Optional offline-friendly weather check (opt-in city forecast).
- **Mini To-Do List**: Pin 3 daily tasks inside a collapsible pet bubble.
- **Voice & Sound Packs**: Optional push-to-talk local command trigger and custom chime packs.

---

## License

[MIT](./LICENSE)
