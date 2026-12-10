/**
 * PixelPaw — Electron Main Process
 * Handles frameless transparent window, cross-platform click-through & dragging,
 * system tray, global shortcut, local JSON persistence, chrono-node calendar
 * parsing, RFC 5545 .ics export, and background reminders.
 */

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  globalShortcut,
  Notification,
  shell,
  nativeImage,
  session,
} = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const chrono = require('chrono-node');

// Linux transparency requires a compositor + enabling transparent visuals before app ready.
// Pass --disable-gpu (or PIXELPAW_DISABLE_GPU=1) as a fallback if black background appears on some drivers.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-transparent-visuals');
  if (process.argv.includes('--disable-gpu') || process.env.PIXELPAW_DISABLE_GPU === '1') {
    app.disableHardwareAcceleration();
  }
}

const WINDOW_WIDTH = 300;
const WINDOW_HEIGHT = 350;
const IS_DEV = process.argv.includes('--dev') || process.env.PIXELPAW_DEV === '1';

// Strict CSP: allows local scripts/styles and the exact importmap hash in renderer/index.html.
const IMPORTMAP_HASH = "'sha256-QHspYcLLOKSarKa9WCONpLgp80qJjPebMyusqjGSeoo='";

const DEFAULT_STATE = {
  petType: 'cat',
  scale: 1.0,
  alwaysOnTop: true,
  startAtLogin: false,
  soundEnabled: true,
  hourlyChime: false,
  position: null,
  events: [],
};

let mainWindow = null;
let tray = null;
let state = { ...DEFAULT_STATE };
let stateFilePath = '';
let eventsDirPath = '';
let isIgnoringMouse = true;
let isDragging = false;
let linuxHoverTimer = null;
let reminderTimer = null;
let lastHourlyChimeHour = -1;

// ---------------------------------------------------------------------------
// Single Instance Lock
// ---------------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.showInactive();
    }
  });
}

// ---------------------------------------------------------------------------
// Local JSON Persistence (app.getPath('userData'))
// ---------------------------------------------------------------------------
function initPaths() {
  const userData = app.getPath('userData');
  stateFilePath = path.join(userData, 'pixelpaw-state.json');
  eventsDirPath = path.join(userData, 'events');
  fs.mkdirSync(eventsDirPath, { recursive: true });
}

function loadState() {
  try {
    if (fs.existsSync(stateFilePath)) {
      const raw = fs.readFileSync(stateFilePath, 'utf8');
      const parsed = JSON.parse(raw);
      state = {
        ...DEFAULT_STATE,
        ...parsed,
        events: Array.isArray(parsed.events) ? parsed.events : [],
      };
    }
  } catch (err) {
    console.warn('Could not load saved state, using defaults:', err.message);
    state = { ...DEFAULT_STATE };
  }
}

function saveState() {
  try {
    fs.writeFileSync(stateFilePath, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save state:', err.message);
  }
}

function getSafePublicState() {
  return {
    petType: state.petType,
    scale: state.scale,
    alwaysOnTop: state.alwaysOnTop,
    startAtLogin: state.startAtLogin,
    soundEnabled: state.soundEnabled,
    hourlyChime: state.hourlyChime,
    position: state.position,
    events: state.events,
    platform: process.platform,
  };
}

// ---------------------------------------------------------------------------
// Window Bounds & Cross-Platform Helpers
// ---------------------------------------------------------------------------
function clampPositionToDisplays(x, y) {
  const displays = screen.getAllDisplays();
  const targetDisplay =
    displays.find((d) => {
      const b = d.workArea;
      return x >= b.x - WINDOW_WIDTH / 2 && x <= b.x + b.width && y >= b.y - WINDOW_HEIGHT / 2 && y <= b.y + b.height;
    }) || screen.getPrimaryDisplay();

  const wa = targetDisplay.workArea;
  const clampedX = Math.max(wa.x, Math.min(Math.round(x), wa.x + wa.width - WINDOW_WIDTH));
  const clampedY = Math.max(wa.y, Math.min(Math.round(y), wa.y + wa.height - WINDOW_HEIGHT));
  return { x: clampedX, y: clampedY };
}

function getInitialPosition() {
  if (state.position && Number.isFinite(state.position.x) && Number.isFinite(state.position.y)) {
    return clampPositionToDisplays(state.position.x, state.position.y);
  }
  const wa = screen.getPrimaryDisplay().workArea;
  return {
    x: wa.x + wa.width - WINDOW_WIDTH - 24,
    y: wa.y + wa.height - WINDOW_HEIGHT,
  };
}

function applyAlwaysOnTop(enabled) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (enabled) {
    // 'screen-saver' keeps the pet floating above normal and fullscreen windows on macOS & Windows
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  } else {
    mainWindow.setAlwaysOnTop(false);
  }
}

function setWindowFocusable(focusable) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (focusable) {
    mainWindow.setFocusable(true);
    mainWindow.focus();
  } else {
    if (mainWindow.isFocused()) {
      mainWindow.blur();
    }
    mainWindow.setFocusable(false);
  }
}

function reclampWindowBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getBounds();
  const clamped = clampPositionToDisplays(bounds.x, bounds.y);
  if (clamped.x !== bounds.x || clamped.y !== bounds.y) {
    mainWindow.setPosition(clamped.x, clamped.y, false);
    state.position = clamped;
    saveState();
  }
}

function setClickThrough(ignore) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (isDragging && ignore) return;
  isIgnoringMouse = Boolean(ignore);

  if (process.platform === 'linux') {
    // Some Linux WMs stop mousemove when forward:true is active; handled via cursor poller below.
    mainWindow.setIgnoreMouseEvents(isIgnoringMouse, { forward: true });
  } else {
    mainWindow.setIgnoreMouseEvents(isIgnoringMouse, { forward: true });
  }
}

function startLinuxHoverRecovery() {
  if (process.platform !== 'linux' || linuxHoverTimer) return;
  linuxHoverTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return;
    if (!isIgnoringMouse || isDragging) return;
    try {
      const cursor = screen.getCursorScreenPoint();
      const bounds = mainWindow.getBounds();
      const relX = cursor.x - bounds.x;
      const relY = cursor.y - bounds.y;
      // Central pet & bottom command dock region
      const inPetZone = relX >= 60 && relX <= bounds.width - 60 && relY >= 120 && relY <= bounds.height - 16;
      if (inPetZone) {
        setClickThrough(false);
      }
    } catch {
      // Ignore transient screen query errors
    }
  }, 65);
}

// ---------------------------------------------------------------------------
// Custom .glb Pet Registry
// ---------------------------------------------------------------------------
function loadCustomPetsConfig() {
  try {
    const cfgPath = path.join(__dirname, 'assets', 'models', 'pets.config.json');
    if (!fs.existsSync(cfgPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (!Array.isArray(parsed.customPets)) return [];
    return parsed.customPets
      .filter((p) => p && typeof p.id === 'string' && typeof p.glb === 'string')
      .map((p) => ({
        id: p.id.trim().toLowerCase(),
        label: typeof p.label === 'string' ? p.label : p.id,
        glb: path.basename(p.glb),
        scale: Number.isFinite(p.scale) ? p.scale : 1.0,
        yOffset: Number.isFinite(p.yOffset) ? p.yOffset : 0,
      }));
  } catch (err) {
    console.warn('Could not read pets.config.json:', err.message);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Window Creation & CSP
// ---------------------------------------------------------------------------
function createMainWindow() {
  const pos = getInitialPosition();

  // Hide Dock icon on macOS so PixelPaw lives quietly in the menu bar & desktop
  if (process.platform === 'darwin' && app.dock) {
    app.dock.hide();
  }

  mainWindow = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    x: pos.x,
    y: pos.y,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false, // Never steal keyboard focus unless command box / settings input is open
    alwaysOnTop: state.alwaysOnTop,
    backgroundColor: '#00000000',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Visible across all virtual desktops / workspaces (and over fullscreen apps on macOS)
  if (process.platform === 'darwin') {
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } else {
    mainWindow.setVisibleOnAllWorkspaces(true);
  }

  applyAlwaysOnTop(state.alwaysOnTop);
  setClickThrough(true);

  // Security: deny navigation away from local renderer and block popups
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.showInactive();
      if (IS_DEV) {
        mainWindow.webContents.openDevTools({ mode: 'detach' });
      }
    }
  });

  mainWindow.on('show', () => {
    mainWindow?.webContents.send('window:visibility', true);
    updateTrayMenu();
  });

  mainWindow.on('hide', () => {
    mainWindow?.webContents.send('window:visibility', false);
    updateTrayMenu();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  startLinuxHoverRecovery();
}

function setupCSP() {
  const htmlPath = path.join(__dirname, 'renderer', 'index.html');
  let dynamicHash = IMPORTMAP_HASH;
  try {
    const html = fs.readFileSync(htmlPath, 'utf8');
    const match = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
    if (match) {
      const digest = crypto.createHash('sha256').update(match[1], 'utf8').digest('base64');
      dynamicHash = `'sha256-${digest}'`;
    }
  } catch {
    // Fallback to constant
  }

  const csp = [
    "default-src 'self'",
    `script-src 'self' ${dynamicHash}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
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

// ---------------------------------------------------------------------------
// Tray Icon & Menu
// ---------------------------------------------------------------------------
function getTrayIcon() {
  const iconName =
    process.platform === 'darwin' ? 'tray-iconTemplate.png' : 'tray-icon.png';
  const iconPath = path.join(__dirname, 'assets', iconName);
  const img = nativeImage.createFromPath(iconPath);
  if (process.platform === 'darwin') {
    img.setTemplateImage(true);
  }
  return img;
}

function updateTrayMenu() {
  if (!tray) return;
  const isVisible = mainWindow ? mainWindow.isVisible() : false;
  const customPets = loadCustomPetsConfig();

  const petSubmenu = [
    {
      label: 'Cat (Mochi)',
      type: 'radio',
      checked: state.petType === 'cat',
      click: () => switchPet('cat'),
    },
    {
      label: 'Dog (Biscuit)',
      type: 'radio',
      checked: state.petType === 'dog',
      click: () => switchPet('dog'),
    },
    {
      label: 'Bird (Pip)',
      type: 'radio',
      checked: state.petType === 'bird',
      click: () => switchPet('bird'),
    },
  ];

  if (customPets.length > 0) {
    petSubmenu.push({ type: 'separator' });
    for (const cp of customPets) {
      petSubmenu.push({
        label: cp.label,
        type: 'radio',
        checked: state.petType === cp.id,
        click: () => switchPet(cp.id),
      });
    }
  }

  const menu = Menu.buildFromTemplate([
    {
      label: isVisible ? 'Hide PixelPaw' : 'Show PixelPaw',
      click: () => toggleVisibility(),
    },
    {
      label: 'Focus Command Box (Cmd/Ctrl+Shift+P)',
      click: () => focusCommandBox(),
    },
    { type: 'separator' },
    {
      label: 'Switch Pet',
      submenu: petSubmenu,
    },
    {
      label: 'Always on Top',
      type: 'checkbox',
      checked: state.alwaysOnTop,
      click: (item) => {
        state.alwaysOnTop = item.checked;
        applyAlwaysOnTop(state.alwaysOnTop);
        saveState();
        broadcastState();
      },
    },
    {
      label: 'Start at Login',
      type: 'checkbox',
      checked: state.startAtLogin,
      click: (item) => {
        applyStartAtLogin(item.checked);
        saveState();
        updateTrayMenu();
        broadcastState();
      },
    },
    {
      label: 'Reset Position (Bottom Right)',
      click: () => {
        const wa = screen.getPrimaryDisplay().workArea;
        const nextPos = {
          x: wa.x + wa.width - WINDOW_WIDTH - 24,
          y: wa.y + wa.height - WINDOW_HEIGHT,
        };
        state.position = nextPos;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setPosition(nextPos.x, nextPos.y, false);
          if (!mainWindow.isVisible()) mainWindow.showInactive();
        }
        saveState();
      },
    },
    {
      label: 'Settings...',
      click: () => {
        if (mainWindow) {
          if (!mainWindow.isVisible()) mainWindow.showInactive();
          setClickThrough(false);
          setWindowFocusable(true);
          mainWindow.webContents.send('ui:open-settings');
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit PixelPaw',
      click: () => app.quit(),
    },
  ]);

  tray.setContextMenu(menu);
}

function createTray() {
  tray = new Tray(getTrayIcon());
  tray.setToolTip('PixelPaw — Desktop Pet Companion');
  updateTrayMenu();

  // Windows & Linux: single-click toggles pet visibility
  tray.on('click', () => {
    if (process.platform !== 'darwin') {
      toggleVisibility();
    }
  });
}

function toggleVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.showInactive();
  }
}

function switchPet(petType) {
  state.petType = petType;
  saveState();
  updateTrayMenu();
  broadcastState();
}

function broadcastState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state:update', getSafePublicState());
  }
}

function focusCommandBox() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) mainWindow.showInactive();
  setClickThrough(false);
  setWindowFocusable(true);
  mainWindow.webContents.send('ui:focus-command');
}

function applyStartAtLogin(enabled) {
  state.startAtLogin = Boolean(enabled);
  if (process.platform === 'darwin' || process.platform === 'win32') {
    try {
      app.setLoginItemSettings({ openAtLogin: state.startAtLogin });
    } catch (err) {
      console.warn('Could not update login item setting:', err.message);
    }
  } else if (process.platform === 'linux') {
    try {
      const autostartDir = path.join(app.getPath('home'), '.config', 'autostart');
      const desktopFile = path.join(autostartDir, 'pixelpaw.desktop');
      if (state.startAtLogin) {
        fs.mkdirSync(autostartDir, { recursive: true });
        const execPath = app.isPackaged ? process.execPath : `${process.execPath} "${__dirname}"`;
        fs.writeFileSync(
          desktopFile,
          `[Desktop Entry]\nType=Application\nName=PixelPaw\nExec=${execPath}\nX-GNOME-Autostart-enabled=true\n`,
          'utf8'
        );
      } else if (fs.existsSync(desktopFile)) {
        fs.unlinkSync(desktopFile);
      }
    } catch (err) {
      console.warn('Could not update Linux autostart entry:', err.message);
    }
  }
}

// ---------------------------------------------------------------------------
// Calendar Parsing & RFC 5545 .ics Export
// ---------------------------------------------------------------------------
function formatICSDateUTC(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    date.getUTCFullYear() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  );
}

function escapeICSText(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function extractEventTitle(rawText, matchedDateText) {
  let title = rawText.replace(matchedDateText, ' ');
  title = title.replace(/\s+/g, ' ').trim();
  title = title.replace(/^(at|on|for|by|the)\s+/i, '').replace(/\s+(at|on|for|by)$/i, '').trim();
  return title || 'PixelPaw Reminder';
}

function buildICSContent(event) {
  const start = new Date(event.startISO);
  const end = new Date(event.endISO);
  const now = new Date();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PixelPaw//Desktop Pet Companion//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id}@pixelpaw.local`,
    `DTSTAMP:${formatICSDateUTC(now)}`,
    `DTSTART:${formatICSDateUTC(start)}`,
    `DTEND:${formatICSDateUTC(end)}`,
    `SUMMARY:${escapeICSText(event.title)}`,
    'DESCRIPTION:Created with PixelPaw Desktop Companion',
    'BEGIN:VALARM',
    'TRIGGER:-PT10M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeICSText(event.title)} starts in 10 minutes`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

async function createCalendarEvent(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Please enter an event like "Meeting tomorrow 3pm".' };
  }

  const trimmed = rawText.trim().slice(0, 240);
  const parsed = chrono.parse(trimmed, new Date(), { forwardDate: true });
  if (!parsed || parsed.length === 0) {
    return {
      ok: false,
      error: 'Could not recognize a date/time. Try "Meeting tomorrow 3pm" or "Dentist 15 Jan 10:30".',
    };
  }

  const first = parsed[0];
  const startDate = first.start.date();
  const endDate = first.end ? first.end.date() : new Date(startDate.getTime() + 60 * 60 * 1000);
  const title = extractEventTitle(trimmed, first.text);
  const id = `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const event = {
    id,
    title,
    startISO: startDate.toISOString(),
    endISO: endDate.toISOString(),
    icsPath: path.join(eventsDirPath, `${id}.ics`),
    reminded10m: false,
    remindedAtTime: false,
  };

  try {
    const ics = buildICSContent(event);
    fs.writeFileSync(event.icsPath, ics, 'utf8');
  } catch (err) {
    return { ok: false, error: `Failed to write calendar file: ${err.message}` };
  }

  state.events.push(event);
  // Keep stored events tidy (prune events older than 14 days)
  const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
  state.events = state.events.filter((e) => new Date(e.endISO).getTime() >= cutoff);
  saveState();
  broadcastState();

  let openWarning = null;
  try {
    const openError = await shell.openPath(event.icsPath);
    if (openError) {
      openWarning = `Saved .ics locally, but no default calendar app opened (${openError}).`;
    }
  } catch (err) {
    openWarning = `Saved .ics locally, could not launch calendar app (${err.message}).`;
  }

  return { ok: true, event, openWarning };
}

// ---------------------------------------------------------------------------
// Native Notifications & Background Reminder / Chime Loop
// ---------------------------------------------------------------------------
function sendNativeNotification(title, body) {
  if (!Notification.isSupported()) return;
  try {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
    const notif = new Notification({
      title: String(title).slice(0, 100),
      body: String(body).slice(0, 240),
      icon,
      silent: !state.soundEnabled,
    });
    notif.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (!mainWindow.isVisible()) mainWindow.showInactive();
      }
    });
    notif.show();
  } catch (err) {
    console.warn('Notification error:', err.message);
  }
}

function startReminderScheduler() {
  if (reminderTimer) clearInterval(reminderTimer);
  reminderTimer = setInterval(() => {
    const now = new Date();
    const nowMs = now.getTime();
    let changed = false;

    for (const evt of state.events) {
      const startMs = new Date(evt.startISO).getTime();
      const diffMs = startMs - nowMs;

      // 10 minutes before reminder (between 10m and 1m before start)
      if (!evt.reminded10m && diffMs <= 10 * 60 * 1000 && diffMs > 60 * 1000) {
        evt.reminded10m = true;
        changed = true;
        const mins = Math.max(1, Math.round(diffMs / 60000));
        const body = `"${evt.title}" starts in ${mins} min`;
        sendNativeNotification('Upcoming Event', body);
        mainWindow?.webContents.send('pet:alert', {
          kind: 'reminder',
          title: 'Upcoming Event',
          body,
        });
      }

      // At event time (within 90s window around start)
      if (!evt.remindedAtTime && diffMs <= 15 * 1000 && diffMs >= -90 * 1000) {
        evt.remindedAtTime = true;
        changed = true;
        const body = `"${evt.title}" is starting now!`;
        sendNativeNotification('Event Starting Now', body);
        mainWindow?.webContents.send('pet:alert', {
          kind: 'reminder',
          title: 'Event Now',
          body,
        });
      }
    }

    if (changed) {
      saveState();
      broadcastState();
    }

    // Optional hourly chime at top of the hour
    if (state.hourlyChime && now.getMinutes() === 0 && now.getHours() !== lastHourlyChimeHour) {
      lastHourlyChimeHour = now.getHours();
      const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      mainWindow?.webContents.send('pet:alert', {
        kind: 'chime',
        title: 'Hourly Chime',
        body: `It's ${timeStr}!`,
      });
    }
  }, 15000);
}

// ---------------------------------------------------------------------------
// Validated IPC Channels
// ---------------------------------------------------------------------------
function isValidSender(event) {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
}

function registerIPC() {
  ipcMain.handle('state:get', (event) => {
    if (!isValidSender(event)) return null;
    return {
      ...getSafePublicState(),
      customPets: loadCustomPetsConfig(),
    };
  });

  ipcMain.handle('settings:update', (event, patch) => {
    if (!isValidSender(event) || !patch || typeof patch !== 'object') return getSafePublicState();

    if (typeof patch.petType === 'string' && patch.petType.trim().length > 0 && patch.petType.length <= 40) {
      state.petType = patch.petType.trim().toLowerCase();
    }
    if (typeof patch.scale === 'number' && Number.isFinite(patch.scale)) {
      state.scale = Math.max(0.7, Math.min(1.4, patch.scale));
    }
    if (typeof patch.alwaysOnTop === 'boolean') {
      state.alwaysOnTop = patch.alwaysOnTop;
      applyAlwaysOnTop(state.alwaysOnTop);
    }
    if (typeof patch.startAtLogin === 'boolean') {
      applyStartAtLogin(patch.startAtLogin);
    }
    if (typeof patch.soundEnabled === 'boolean') {
      state.soundEnabled = patch.soundEnabled;
    }
    if (typeof patch.hourlyChime === 'boolean') {
      state.hourlyChime = patch.hourlyChime;
    }

    saveState();
    updateTrayMenu();
    broadcastState();
    return getSafePublicState();
  });

  ipcMain.on('window:set-ignore-mouse', (event, ignore) => {
    if (!isValidSender(event) || typeof ignore !== 'boolean') return;
    setClickThrough(ignore);
  });

  ipcMain.on('window:set-focusable', (event, focusable) => {
    if (!isValidSender(event) || typeof focusable !== 'boolean') return;
    setWindowFocusable(focusable);
  });

  ipcMain.on('window:drag-start', (event) => {
    if (!isValidSender(event)) return;
    isDragging = true;
    setClickThrough(false);
  });

  ipcMain.on('window:drag-move', (event, payload) => {
    if (!isValidSender(event) || !mainWindow || mainWindow.isDestroyed()) return;
    if (!payload || !Number.isFinite(payload.dx) || !Number.isFinite(payload.dy)) return;
    const bounds = mainWindow.getBounds();
    const clamped = clampPositionToDisplays(bounds.x + payload.dx, bounds.y + payload.dy);
    mainWindow.setPosition(clamped.x, clamped.y, false);
  });

  ipcMain.on('window:drag-end', (event) => {
    if (!isValidSender(event) || !mainWindow || mainWindow.isDestroyed()) return;
    isDragging = false;
    const bounds = mainWindow.getBounds();
    state.position = { x: bounds.x, y: bounds.y };
    saveState();
  });

  ipcMain.on('window:nudge-x', (event, dx) => {
    if (!isValidSender(event) || !mainWindow || mainWindow.isDestroyed() || isDragging) return;
    if (typeof dx !== 'number' || !Number.isFinite(dx) || Math.abs(dx) > 40) return;
    const bounds = mainWindow.getBounds();
    const clamped = clampPositionToDisplays(bounds.x + dx, bounds.y);
    if (clamped.x !== bounds.x) {
      mainWindow.setPosition(clamped.x, bounds.y, false);
      state.position = { x: clamped.x, y: bounds.y };
    }
  });

  ipcMain.handle('calendar:add', async (event, text) => {
    if (!isValidSender(event)) return { ok: false, error: 'Unauthorized sender' };
    return createCalendarEvent(text);
  });

  ipcMain.handle('calendar:delete', (event, id) => {
    if (!isValidSender(event) || typeof id !== 'string') return { ok: false };
    state.events = state.events.filter((e) => e.id !== id);
    saveState();
    broadcastState();
    return { ok: true };
  });

  ipcMain.handle('calendar:open-ics', async (event, icsPath) => {
    if (!isValidSender(event) || typeof icsPath !== 'string') return { ok: false, error: 'Invalid path' };
    const resolved = path.resolve(icsPath);
    if (!resolved.startsWith(path.resolve(eventsDirPath))) {
      return { ok: false, error: 'Access denied outside events directory' };
    }
    if (!fs.existsSync(resolved)) {
      return { ok: false, error: 'Calendar file no longer exists on disk' };
    }
    const errStr = await shell.openPath(resolved);
    return errStr ? { ok: false, error: errStr } : { ok: true };
  });

  ipcMain.on('notify:show', (event, payload) => {
    if (!isValidSender(event) || !payload || typeof payload !== 'object') return;
    const title = typeof payload.title === 'string' ? payload.title : 'PixelPaw';
    const body = typeof payload.body === 'string' ? payload.body : '';
    sendNativeNotification(title, body);
  });
}

// ---------------------------------------------------------------------------
// App Lifecycle
// ---------------------------------------------------------------------------
app.whenReady().then(() => {
  initPaths();
  loadState();
  setupCSP();
  registerIPC();
  createMainWindow();
  createTray();
  startReminderScheduler();

  // Keep the pet within bounds across multi-monitor setups and resolution changes
  screen.on('display-metrics-changed', reclampWindowBounds);
  screen.on('display-added', reclampWindowBounds);
  screen.on('display-removed', reclampWindowBounds);

  // Global shortcut: Cmd/Ctrl + Shift + P focuses the command box
  const registered = globalShortcut.register('CommandOrControl+Shift+P', focusCommandBox);
  if (!registered) {
    console.warn('Global shortcut CommandOrControl+Shift+P could not be registered.');
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    } else if (mainWindow && !mainWindow.isVisible()) {
      mainWindow.showInactive();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (linuxHoverTimer) clearInterval(linuxHoverTimer);
  if (reminderTimer) clearInterval(reminderTimer);
  if (mainWindow && !mainWindow.isDestroyed()) {
    const bounds = mainWindow.getBounds();
    state.position = { x: bounds.x, y: bounds.y };
    saveState();
  }
});

// Keep running in tray when windows hide on non-macOS unless Quit is selected
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
