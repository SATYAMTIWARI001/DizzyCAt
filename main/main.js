/**
 * PixelPaw — Electron Main Entry Point
 * Bootstraps single-instance lock, Linux transparent visuals, strict CSP,
 * local JSON store, overlay & panel windows, tray menu, timers, calendar,
 * and global shortcut (default Cmd/Ctrl+Shift+P).
 */

const { app, globalShortcut, Notification, nativeImage, session } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const { Store } = require('./store');
const { WindowManager } = require('./windows');
const { TrayManager } = require('./tray');
const { TimerManager } = require('./timers');
const { CalendarManager } = require('./calendar');
const { VoiceManager } = require('./voice/voice-manager');
const { registerIPC } = require('./ipc');

const ROOT = path.resolve(__dirname, '..');
const IS_DEV = process.argv.includes('--dev') || process.env.PIXELPAW_DEV === '1';
const TEST_CAT_MODE = process.argv.includes('--test-cat') || process.env.PIXELPAW_TEST_CAT === '1';

// Linux transparency requires a running compositor + --enable-transparent-visuals.
// Optional --disable-gpu flag serves as a fallback on GPU drivers that render a black box.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-transparent-visuals');
  if (process.argv.includes('--disable-gpu') || process.env.PIXELPAW_DISABLE_GPU === '1') {
    app.disableHardwareAcceleration();
  }
}

let store = null;
let windows = null;
let tray = null;
let timers = null;
let calendar = null;
let voice = null;

// Single instance lock: if already running, open Settings cleanly (unless in test-cat mode)
if (!TEST_CAT_MODE) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      windows?.createOrShowPanel();
    });
  }
}

function setupCSP() {
  let importmapHash = '';
  try {
    const html = fs.readFileSync(path.join(ROOT, 'overlay', 'index.html'), 'utf8');
    const match = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
    if (match) {
      const digest = crypto.createHash('sha256').update(match[1], 'utf8').digest('base64');
      importmapHash = `'sha256-${digest}'`;
    }
  } catch {
    // Verified separately by scripts/verify.js
  }

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${importmapHash}`.trim(),
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
      },
    });
  });
}

function sendNotification(title, body) {
  if (!Notification.isSupported()) return;
  try {
    const icon = nativeImage.createFromPath(path.join(ROOT, 'assets', 'icons', 'icon.png'));
    const silent = !store?.get().behavior?.sounds;
    const notif = new Notification({
      title: String(title).slice(0, 100),
      body: String(body).slice(0, 240),
      icon,
      silent,
    });
    notif.on('click', () => {
      windows?.createOrShowPanel();
    });
    notif.show();
  } catch (err) {
    console.warn('Notification error:', err.message);
  }
}

function applyStartAtLogin(enabled) {
  const openAtLogin = Boolean(enabled);
  if (process.platform === 'darwin' || process.platform === 'win32') {
    try {
      app.setLoginItemSettings({ openAtLogin });
    } catch (err) {
      console.warn('Login item setting error:', err.message);
    }
  } else if (process.platform === 'linux') {
    try {
      const autostartDir = path.join(app.getPath('home'), '.config', 'autostart');
      const desktopFile = path.join(autostartDir, 'pixelpaw.desktop');
      if (openAtLogin) {
        fs.mkdirSync(autostartDir, { recursive: true });
        const execPath = app.isPackaged ? process.execPath : `${process.execPath} "${ROOT}"`;
        fs.writeFileSync(
          desktopFile,
          `[Desktop Entry]\nType=Application\nName=PixelPaw\nExec=${execPath}\nX-GNOME-Autostart-enabled=true\n`,
          'utf8'
        );
      } else if (fs.existsSync(desktopFile)) {
        fs.unlinkSync(desktopFile);
      }
    } catch (err) {
      console.warn('Linux autostart error:', err.message);
    }
  }
}

function registerGlobalShortcuts(panelShortcut = 'CommandOrControl+Shift+P', voiceCfg = {}) {
  globalShortcut.unregisterAll();
  const ok = globalShortcut.register(panelShortcut, () => {
    windows?.togglePanel();
  });
  if (!ok) {
    console.warn(`Could not register global shortcut: ${panelShortcut}`);
  }

  const pttAccel = voiceCfg?.pttShortcut || 'CommandOrControl+Shift+Space';
  if (pttAccel !== panelShortcut) {
    globalShortcut.register(pttAccel, () => {
      voice?.togglePushToTalk();
    });
  }

  const panicAccel = voiceCfg?.panicShortcut || 'CommandOrControl+Shift+M';
  if (panicAccel !== panelShortcut && panicAccel !== pttAccel) {
    globalShortcut.register(panicAccel, () => {
      voice?.toggleMute();
    });
  }
}

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) {
    app.dock.hide();
  }

  store = new Store(app.getPath('userData'));
  if (TEST_CAT_MODE && store.get().petEnabled === false) {
    store.update({ petEnabled: true });
  }
  setupCSP();

  windows = new WindowManager(store, {
    isDev: IS_DEV,
    testCatMode: TEST_CAT_MODE,
    onPanelVisibility: () => tray?.updateMenu(),
  });

  const broadcastAll = () => {
    tray?.updateMenu();
    windows?.broadcast('state:changed', {
      ...store.get(),
      timers: timers?.getTimers() || [],
      voiceStatus: voice?.getPublicStatus() || null,
    });
  };

  timers = new TimerManager(store, {
    onUpdate: (list) => {
      windows?.broadcast('timers:updated', list);
    },
    onComplete: (timer) => {
      const title = 'Timer Finished';
      const body = `${timer.label} is done!`;
      sendNotification(title, body);
      windows?.broadcastToActiveOverlay('overlay:alert', { kind: 'timer', title, body });
      broadcastAll();
    },
  });

  calendar = new CalendarManager(store, {
    onEventsChange: (list) => {
      windows?.broadcast('events:updated', list);
    },
    onReminder: ({ title, body }) => {
      sendNotification(title, body);
      windows?.broadcastToActiveOverlay('overlay:alert', { kind: 'calendar', title, body });
    },
    onHourlyChime: (now) => {
      const hour12 = !store.get().time?.format24h;
      const t = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12 });
      windows?.broadcastToActiveOverlay('overlay:alert', {
        kind: 'chime',
        title: 'Hourly Chime',
        body: `It is ${t}`,
      });
    },
  });

  voice = new VoiceManager({
    store,
    windows,
    timers,
    calendar,
    tray,
    broadcastAll,
  });

  tray = new TrayManager(store, windows, {
    voice,
    onStateChanged: broadcastAll,
  });
  voice.tray = tray;

  registerIPC({
    store,
    windows,
    timers,
    calendar,
    tray,
    voice,
    applyStartAtLogin,
    registerGlobalShortcut: (accel) => registerGlobalShortcuts(accel, store.get().voice),
    sendNotification,
  });

  windows.syncOverlays();

  if (TEST_CAT_MODE) {
    console.log('[PixelPaw] Running in --test-cat mode (overlay only + detached DevTools)');
    return;
  }

  tray.create();
  timers.startLoop();
  calendar.startScheduler();
  voice.init();
  registerGlobalShortcuts(
    store.get().settings?.shortcut || 'CommandOrControl+Shift+P',
    store.get().voice
  );

  app.on('activate', () => {
    windows?.createOrShowPanel();
  });
});

app.on('before-quit', () => {
  windows?.setQuitting(true);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  timers?.stopLoop();
  calendar?.stopScheduler();
  voice?.destroy();
  windows?.destroy();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
