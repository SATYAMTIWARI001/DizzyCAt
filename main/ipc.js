/**
 * PixelPaw — Validated IPC Router
 * Strictly validates every IPC sender and payload before mutating state or calling Electron APIs.
 */

const { ipcMain, app } = require('electron');
const fs = require('fs');
const path = require('path');
const { sanitizeSafeUrl } = require('./voice/safety');

const ROOT = path.resolve(__dirname, '..');

function loadPetsConfig() {
  try {
    const raw = fs.readFileSync(path.join(ROOT, 'assets', 'models', 'pets.json'), 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.warn('Could not load assets/models/pets.json:', err.message);
    return { defaultPet: 'cat', pets: [] };
  }
}

function sanitizePatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return {};
  const clean = {};

  if (typeof patch.petEnabled === 'boolean') clean.petEnabled = patch.petEnabled;
  if (typeof patch.paused === 'boolean') clean.paused = patch.paused;
  if (typeof patch.petType === 'string' && patch.petType.trim() && patch.petType.length <= 40) {
    clean.petType = patch.petType.trim().toLowerCase();
  }
  if (typeof patch.furPattern === 'string' && patch.furPattern.length <= 32) {
    clean.furPattern = patch.furPattern;
  }
  if (typeof patch.eyeColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.eyeColor)) {
    clean.eyeColor = patch.eyeColor;
  }
  if (patch.sizes && typeof patch.sizes === 'object') {
    clean.sizes = {};
    for (const [k, v] of Object.entries(patch.sizes)) {
      if (typeof k === 'string' && typeof v === 'number' && Number.isFinite(v)) {
        clean.sizes[k.slice(0, 32)] = Math.max(50, Math.min(300, Math.round(v)));
      }
    }
  }
  if (patch.outfits && typeof patch.outfits === 'object') {
    clean.outfits = {};
    for (const slot of ['head', 'face', 'neck', 'back']) {
      if (slot in patch.outfits) {
        const item = patch.outfits[slot];
        if (item === null) {
          clean.outfits[slot] = null;
        } else if (item && typeof item === 'object' && typeof item.id === 'string') {
          clean.outfits[slot] = {
            id: item.id.slice(0, 40),
            color: typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color) ? item.color : '#e63946',
          };
        }
      }
    }
  }
  if (patch.behavior && typeof patch.behavior === 'object') {
    const b = patch.behavior;
    clean.behavior = {};
    if (typeof b.roaming === 'boolean') clean.behavior.roaming = b.roaming;
    if (typeof b.stayInOneSpot === 'boolean') clean.behavior.stayInOneSpot = b.stayInOneSpot;
    if (b.roamArea === 'bottom' || b.roamArea === 'whole') clean.behavior.roamArea = b.roamArea;
    if (['lazy', 'normal', 'hyper'].includes(b.activityLevel)) clean.behavior.activityLevel = b.activityLevel;
    if (typeof b.sleepMinutes === 'number' && Number.isFinite(b.sleepMinutes)) {
      clean.behavior.sleepMinutes = Math.max(1, Math.min(60, Math.round(b.sleepMinutes)));
    }
    if (typeof b.sounds === 'boolean') clean.behavior.sounds = b.sounds;
    if (typeof b.personalityLines === 'boolean') clean.behavior.personalityLines = b.personalityLines;
    if (b.fpsCap === 30 || b.fpsCap === 60) clean.behavior.fpsCap = b.fpsCap;
  }
  if (patch.time && typeof patch.time === 'object') {
    clean.time = {};
    if (typeof patch.time.format24h === 'boolean') clean.time.format24h = patch.time.format24h;
    if (typeof patch.time.hourlyChime === 'boolean') clean.time.hourlyChime = patch.time.hourlyChime;
  }
  if (patch.settings && typeof patch.settings === 'object') {
    const s = patch.settings;
    clean.settings = {};
    if (typeof s.alwaysOnTop === 'boolean') clean.settings.alwaysOnTop = s.alwaysOnTop;
    if (typeof s.startAtLogin === 'boolean') clean.settings.startAtLogin = s.startAtLogin;
    if (typeof s.shortcut === 'string' && s.shortcut.length > 0 && s.shortcut.length <= 48) {
      clean.settings.shortcut = s.shortcut;
    }
    if (['system', 'light', 'dark'].includes(s.theme)) clean.settings.theme = s.theme;
    if (['all', 'primary'].includes(s.multiMonitor)) clean.settings.multiMonitor = s.multiMonitor;
  }
  if (patch.voice && typeof patch.voice === 'object') {
    const v = patch.voice;
    clean.voice = {};
    if (typeof v.enabled === 'boolean') clean.voice.enabled = v.enabled;
    if (['wake', 'ptt', 'always', 'off'].includes(v.mode)) clean.voice.mode = v.mode;
    if (typeof v.wakePhrase === 'string' && v.wakePhrase.trim().length > 0 && v.wakePhrase.length <= 40) {
      clean.voice.wakePhrase = v.wakePhrase.trim().toLowerCase();
    }
    if (['en-us', 'en-in', 'hi'].includes(v.modelId)) clean.voice.modelId = v.modelId;
    if (typeof v.micDeviceId === 'string' && v.micDeviceId.length <= 160) clean.voice.micDeviceId = v.micDeviceId;
    if (typeof v.muted === 'boolean') clean.voice.muted = v.muted;
    if (typeof v.pttShortcut === 'string' && v.pttShortcut.length > 0 && v.pttShortcut.length <= 48) {
      clean.voice.pttShortcut = v.pttShortcut;
    }
    if (typeof v.panicShortcut === 'string' && v.panicShortcut.length > 0 && v.panicShortcut.length <= 48) {
      clean.voice.panicShortcut = v.panicShortcut;
    }
    if (typeof v.ttsVoice === 'string' && v.ttsVoice.length <= 80) clean.voice.ttsVoice = v.ttsVoice;
    if (typeof v.ttsRate === 'number' && Number.isFinite(v.ttsRate)) {
      clean.voice.ttsRate = Math.max(0.5, Math.min(2.0, v.ttsRate));
    }
    if (typeof v.ttsVolume === 'number' && Number.isFinite(v.ttsVolume)) {
      clean.voice.ttsVolume = Math.max(0, Math.min(100, Math.round(v.ttsVolume)));
    }
    if (typeof v.speakResponses === 'boolean') clean.voice.speakResponses = v.speakResponses;
    if (typeof v.bubblesOnly === 'boolean') clean.voice.bubblesOnly = v.bubblesOnly;
    if (typeof v.confidenceThreshold === 'number' && Number.isFinite(v.confidenceThreshold)) {
      clean.voice.confidenceThreshold = Math.max(0.2, Math.min(0.95, v.confidenceThreshold));
    }
    if (['high', 'medium', 'all'].includes(v.confirmationLevel)) clean.voice.confirmationLevel = v.confirmationLevel;
    if (typeof v.whisperDictation === 'boolean') clean.voice.whisperDictation = v.whisperDictation;
    if (typeof v.onboardingDone === 'boolean') clean.voice.onboardingDone = v.onboardingDone;
    if (v.bookmarks && typeof v.bookmarks === 'object' && !Array.isArray(v.bookmarks)) {
      clean.voice.bookmarks = {};
      for (const [bk, url] of Object.entries(v.bookmarks)) {
        const cleanKey = String(bk || '').trim().toLowerCase().slice(0, 32);
        const safeUrl = sanitizeSafeUrl(url);
        if (cleanKey && safeUrl) clean.voice.bookmarks[cleanKey] = safeUrl;
      }
    }
    if (Array.isArray(v.macros)) {
      clean.voice.macros = v.macros
        .filter((m) => m && typeof m.trigger === 'string' && Array.isArray(m.steps))
        .slice(0, 40)
        .map((m, idx) => ({
          id: typeof m.id === 'string' ? m.id.slice(0, 32) : `macro_${idx}`,
          trigger: m.trigger.trim().slice(0, 48),
          steps: m.steps.map((st) => String(st || '').trim().slice(0, 120)).filter(Boolean).slice(0, 8),
        }))
        .filter((m) => m.trigger && m.steps.length > 0);
    }
  }

  return clean;
}

function registerIPC({
  store,
  windows,
  timers,
  calendar,
  tray,
  voice,
  applyStartAtLogin,
  registerGlobalShortcut,
  sendNotification,
}) {
  const buildPublicSnapshot = () => ({
    ...store.get(),
    timers: timers.getTimers(),
    petsConfig: loadPetsConfig(),
    voiceStatus: voice?.getPublicStatus() || null,
    platform: process.platform,
  });

  const broadcastAll = () => {
    tray.updateMenu();
    windows.broadcast('state:changed', buildPublicSnapshot());
  };

  ipcMain.handle('state:get', (event) => {
    if (!windows.isValidAnySender(event.sender)) return null;
    return buildPublicSnapshot();
  });

  ipcMain.handle('state:update', (event, rawPatch) => {
    if (!windows.isValidAnySender(event.sender)) return null;
    const patch = sanitizePatch(rawPatch);
    const prevSettings = { ...store.get().settings };
    const prevPetEnabled = store.get().petEnabled;

    store.update(patch);
    const nextSettings = store.get().settings;

    if (patch.petEnabled !== undefined && patch.petEnabled !== prevPetEnabled) {
      windows.syncOverlays();
    }
    if (patch.settings?.alwaysOnTop !== undefined) {
      for (const entry of windows.overlays.values()) {
        windows.applyOverlayTopLevel(entry.win);
      }
    }
    if (patch.settings?.multiMonitor !== undefined && patch.settings.multiMonitor !== prevSettings.multiMonitor) {
      windows.syncOverlays();
    }
    if (patch.settings?.startAtLogin !== undefined) {
      applyStartAtLogin(nextSettings.startAtLogin);
    }
    if (patch.settings?.shortcut && patch.settings.shortcut !== prevSettings.shortcut) {
      registerGlobalShortcut(nextSettings.shortcut);
    }
    if (patch.voice) {
      voice?.pushConfigToWorker();
      if (patch.voice.pttShortcut || patch.voice.panicShortcut) {
        registerGlobalShortcut(nextSettings.shortcut);
      }
    }

    broadcastAll();
    return buildPublicSnapshot();
  });

  ipcMain.handle('state:reset', (event) => {
    if (!windows.isValidAnySender(event.sender)) return null;
    store.resetDefaults();
    applyStartAtLogin(false);
    windows.activeDisplayId = null;
    windows.syncOverlays();
    registerGlobalShortcut(store.get().settings.shortcut);
    broadcastAll();
    return buildPublicSnapshot();
  });

  // Overlay-specific channels
  ipcMain.on('overlay:set-ignore-mouse', (event, ignore) => {
    const found = windows.getOverlayEntryByWebContents(event.sender);
    if (!found || typeof ignore !== 'boolean') return;
    windows.setOverlayIgnoreMouse(found.displayId, ignore);
  });

  ipcMain.on('overlay:set-focusable', (event, focusable) => {
    const found = windows.getOverlayEntryByWebContents(event.sender);
    if (!found || typeof focusable !== 'boolean') return;
    windows.setOverlayFocusable(found.displayId, focusable);
  });

  ipcMain.on('overlay:update-pet-rect', (event, rect) => {
    const found = windows.getOverlayEntryByWebContents(event.sender);
    if (!found || !rect || typeof rect !== 'object') return;
    if (
      Number.isFinite(rect.left) &&
      Number.isFinite(rect.top) &&
      Number.isFinite(rect.right) &&
      Number.isFinite(rect.bottom)
    ) {
      windows.updateOverlayPetRect(found.displayId, rect);
    }
  });

  ipcMain.on('overlay:save-anchor', (event, anchor) => {
    const found = windows.getOverlayEntryByWebContents(event.sender);
    if (!found || !anchor || typeof anchor !== 'object') return;
    if (Number.isFinite(anchor.xRatio) && Number.isFinite(anchor.yRatio)) {
      store.update({
        petAnchor: {
          displayId: found.displayId,
          xRatio: Math.max(0, Math.min(1, anchor.xRatio)),
          yRatio: Math.max(0, Math.min(1, anchor.yRatio)),
        },
      });
    }
  });

  ipcMain.on('overlay:transfer-display', (event, payload) => {
    const found = windows.getOverlayEntryByWebContents(event.sender);
    if (!found || !payload || typeof payload.targetDisplayId !== 'number') return;
    windows.transferPetToDisplay({
      targetDisplayId: payload.targetDisplayId,
      normX: Math.max(0, Math.min(1, Number(payload.normX) || 0.5)),
      normY: Math.max(0, Math.min(1, Number(payload.normY) || 1.0)),
      facing: Number(payload.facing) || 1,
      roamState: typeof payload.roamState === 'string' ? payload.roamState : 'walk',
    });
  });

  // Panel <-> Overlay coordination
  ipcMain.on('panel:open', (event, section) => {
    if (!windows.isValidAnySender(event.sender)) return;
    windows.createOrShowPanel(typeof section === 'string' ? section : null);
  });

  ipcMain.on('panel:toggle', (event) => {
    if (!windows.isValidAnySender(event.sender)) return;
    windows.togglePanel();
  });

  ipcMain.on('app:quit', (event) => {
    if (!windows.isValidAnySender(event.sender)) return;
    windows.setQuitting(true);
    app.quit();
  });

  ipcMain.on('overlay:dispatch-action', (event, action) => {
    if (!windows.isValidAnySender(event.sender) || !action || typeof action !== 'object') return;
    windows.broadcastToActiveOverlay('overlay:action', action);
  });

  // Timers
  ipcMain.handle('timer:add', (event, { seconds, label }) => {
    if (!windows.isValidAnySender(event.sender)) return null;
    const t = timers.addTimer(seconds, label);
    broadcastAll();
    return t;
  });

  ipcMain.handle('timer:toggle-pause', (event, id) => {
    if (!windows.isValidAnySender(event.sender) || typeof id !== 'string') return null;
    const t = timers.togglePause(id);
    broadcastAll();
    return t;
  });

  ipcMain.handle('timer:cancel', (event, id) => {
    if (!windows.isValidAnySender(event.sender) || typeof id !== 'string') return false;
    timers.cancelTimer(id);
    broadcastAll();
    return true;
  });

  // Calendar
  ipcMain.handle('calendar:add', async (event, text) => {
    if (!windows.isValidAnySender(event.sender)) return { ok: false, error: 'Unauthorized' };
    const res = await calendar.addNaturalEvent(text);
    if (res.ok) broadcastAll();
    return res;
  });

  ipcMain.handle('calendar:update', async (event, { id, title, startISO }) => {
    if (!windows.isValidAnySender(event.sender) || typeof id !== 'string') return { ok: false };
    const res = await calendar.updateEvent(id, { title, startISO });
    if (res.ok) broadcastAll();
    return res;
  });

  ipcMain.handle('calendar:delete', (event, id) => {
    if (!windows.isValidAnySender(event.sender) || typeof id !== 'string') return { ok: false };
    const res = calendar.deleteEvent(id);
    broadcastAll();
    return res;
  });

  ipcMain.handle('calendar:reexport', async (event, id) => {
    if (!windows.isValidAnySender(event.sender) || typeof id !== 'string') return { ok: false };
    return calendar.reexportEvent(id);
  });

  // Native Notifications
  ipcMain.on('notify:show', (event, payload) => {
    if (!windows.isValidAnySender(event.sender) || !payload || typeof payload !== 'object') return;
    sendNotification(payload.title || 'PixelPaw', payload.body || '');
  });

  // Voice Assistant, Text Command Parsing, TTS, Model Download, Confirmations & History
  ipcMain.handle('voice:status', (event) => {
    if (!windows.isValidAnySender(event.sender)) return null;
    return voice?.getPublicStatus() || null;
  });

  ipcMain.handle('voice:run-command', async (event, { text, source }) => {
    if (!windows.isValidAnySender(event.sender)) return { ok: false };
    return voice.handleTranscript(text, { source: source === 'voice' ? 'voice' : 'text', asrConfidence: 1.0 });
  });

  ipcMain.handle('voice:confirm', async (event, confirmed) => {
    if (!windows.isValidAnySender(event.sender)) return { ok: false };
    return voice.resolvePendingConfirmation(Boolean(confirmed));
  });

  ipcMain.handle('voice:toggle-mute', (event) => {
    if (!windows.isValidAnySender(event.sender)) return false;
    return voice.toggleMute();
  });

  ipcMain.handle('voice:check-mic-permission', async (event) => {
    if (!windows.isValidAnySender(event.sender)) return { granted: false };
    return voice.checkMicPermission();
  });

  ipcMain.handle('voice:open-permission', async (event, kind) => {
    if (!windows.isValidAnySender(event.sender)) return { ok: false };
    return voice.openPermissionSettings(String(kind || 'microphone'));
  });

  ipcMain.handle('voice:download-model', async (event, modelId) => {
    if (!windows.isValidAnySender(event.sender)) return { ok: false };
    return voice.downloadVoiceModel(String(modelId || 'en-us'));
  });

  ipcMain.handle('voice:list-tts-voices', async (event) => {
    if (!windows.isValidAnySender(event.sender)) return [];
    return voice.tts.listVoices();
  });

  ipcMain.handle('voice:test-tts', async (event, text) => {
    if (!windows.isValidAnySender(event.sender)) return { ok: false };
    const v = store.get().voice || {};
    return voice.tts.speak(String(text || 'Meow! Hello, I am PixelPaw, your offline desktop companion.'), {
      voice: v.ttsVoice || '',
      rate: v.ttsRate || 1.0,
      volume: v.ttsVolume ?? 85,
      interrupt: true,
    });
  });

  ipcMain.handle('voice:stop-tts', (event) => {
    if (!windows.isValidAnySender(event.sender)) return false;
    voice.tts.stop();
    return true;
  });

  ipcMain.handle('voice:refresh-apps', async (event) => {
    if (!windows.isValidAnySender(event.sender)) return [];
    const apps = await voice.appIndex.refresh();
    broadcastAll();
    return apps;
  });

  ipcMain.handle('voice:undo-history', async (event, id) => {
    if (!windows.isValidAnySender(event.sender)) return { ok: false };
    return voice.undoHistoryEntry(String(id || ''));
  });

  ipcMain.handle('voice:clear-history', (event) => {
    if (!windows.isValidAnySender(event.sender)) return false;
    voice.history.clear();
    broadcastAll();
    return true;
  });
}

module.exports = { registerIPC, loadPetsConfig };
