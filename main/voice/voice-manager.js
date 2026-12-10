/**
 * PixelPaw — Offline Voice Assistant Manager
 *
 * Orchestrates:
 *  - Hidden lightweight Voice Worker window (`renderer/voice/worker-host.html`)
 *  - Offline Vosk model status & in-app downloader
 *  - OS-native OfflineTTS (with automatic recognizer pause while speaking)
 *  - AppIndex discovery, IntentParser, Safety allowlist validation, and 10s HIGH-danger confirmations
 *  - Push-to-Talk & Panic Mute Microphone shortcuts + macOS/Windows/Linux mic permission checks
 *  - Command History & Undo execution
 */

const path = require('path');
const { BrowserWindow, ipcMain, systemPreferences, shell } = require('electron');
const { OfflineTTS } = require('./tts');
const { AppIndex } = require('./app-index');
const { IntentParser, getAllowedIntentSet, getCommandCheatSheet } = require('./intent-parser');
const {
  DANGER_LEVELS,
  validateIntentAndSlots,
  needsConfirmation,
  CommandHistory,
} = require('./safety');
const { executeAllowedIntent, executeUndoAction } = require('./actions');
const {
  getAllModelStatus,
  isModelInstalled,
  downloadModel,
  readModelArchiveBuffer,
} = require('../../scripts/download-models');

const ROOT = path.resolve(__dirname, '..', '..');

const PERMISSION_URLS = {
  darwin: {
    microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
    automation: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
    accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  },
  win32: {
    microphone: 'ms-settings:privacy-microphone',
  },
};

class VoiceManager {
  constructor({ store, windows, timers, calendar, tray, broadcastAll }) {
    this.store = store;
    this.windows = windows;
    this.timers = timers;
    this.calendar = calendar;
    this.tray = tray;
    this.broadcastAll = broadcastAll;

    this.tts = new OfflineTTS();
    this.appIndex = new AppIndex();
    this.parser = new IntentParser();
    this.history = new CommandHistory(store);
    this.allowedIntents = getAllowedIntentSet();

    this.workerWin = null;
    this.workerReady = false;
    this.voicePhase = 'idle';
    this.lastTranscript = '';
    this.lastLevel = 0;
    this.lastStatus = { ready: false, message: 'Voice standby' };
    this.pendingConfirm = null;
    this.pendingTimer = null;
    this.pttActive = false;

    this._bindTTSEvents();
    this._registerWorkerIPC();
  }

  async init() {
    await this.appIndex.refresh();
    const v = this.store.get().voice || {};
    if (v.enabled && v.mode !== 'off') {
      this.ensureWorkerWindow();
    }
  }

  _bindTTSEvents() {
    this.tts.on('started', () => {
      if (this.workerWin && !this.workerWin.isDestroyed()) {
        this.workerWin.webContents.send('voice:tts-speaking', true);
      }
      this._emitVoiceHUD({ state: 'talking' });
      this.windows.broadcastToActiveOverlay('overlay:action', { type: 'voice-reaction', state: 'talking' });
    });

    this.tts.on('finished', () => {
      if (this.workerWin && !this.workerWin.isDestroyed()) {
        this.workerWin.webContents.send('voice:tts-speaking', false);
      }
      this._emitVoiceHUD({ state: this.voicePhase });
      this.windows.broadcastToActiveOverlay('overlay:action', {
        type: 'voice-reaction',
        state: this.voicePhase === 'command_listening' ? 'listening' : 'idle',
      });
    });
  }

  _registerWorkerIPC() {
    ipcMain.handle('voice-worker:get-model', (event, modelId) => {
      if (!this.workerWin || event.sender !== this.workerWin.webContents) return null;
      return readModelArchiveBuffer(modelId);
    });

    ipcMain.on('voice-worker:ready', (event) => {
      if (!this.workerWin || event.sender !== this.workerWin.webContents) return;
      this.workerReady = true;
      this.pushConfigToWorker();
    });

    ipcMain.on('voice-worker:status', (event, status) => {
      if (!this.workerWin || event.sender !== this.workerWin.webContents) return;
      this.lastStatus = status || { ready: false };
      this.windows.broadcast('voice:status', this.getPublicStatus());
    });

    ipcMain.on('voice-worker:phase', (event, phase) => {
      if (!this.workerWin || event.sender !== this.workerWin.webContents) return;
      this.voicePhase = phase || 'idle';
      this._emitVoiceHUD({ state: this.voicePhase });
      if (this.voicePhase === 'command_listening') {
        this.windows.broadcastToActiveOverlay('overlay:action', { type: 'voice-reaction', state: 'listening' });
      } else if (!this.tts.speaking) {
        this.windows.broadcastToActiveOverlay('overlay:action', { type: 'voice-reaction', state: 'idle' });
      }
    });

    ipcMain.on('voice-worker:level', (event, rms) => {
      if (!this.workerWin || event.sender !== this.workerWin.webContents) return;
      this.lastLevel = Number(rms) || 0;
      this.windows.broadcast('voice:level', this.lastLevel);
    });

    ipcMain.on('voice-worker:wake', (event) => {
      if (!this.workerWin || event.sender !== this.workerWin.webContents) return;
      this.windows.broadcastToActiveOverlay('overlay:action', { type: 'voice-wake' });
    });

    ipcMain.on('voice-worker:partial', (event, partial) => {
      if (!this.workerWin || event.sender !== this.workerWin.webContents) return;
      this._emitVoiceHUD({ state: 'command_listening', transcript: partial });
      this.windows.broadcast('voice:partial', partial);
    });

    ipcMain.on('voice-worker:transcript', (event, payload) => {
      if (!this.workerWin || event.sender !== this.workerWin.webContents) return;
      if (!payload?.text) return;
      this.handleTranscript(payload.text, {
        source: 'voice',
        asrConfidence: payload.confidence ?? 0.85,
      });
    });
  }

  ensureWorkerWindow() {
    if (this.workerWin && !this.workerWin.isDestroyed()) return;
    this.workerReady = false;
    this.workerWin = new BrowserWindow({
      width: 320,
      height: 200,
      show: false,
      skipTaskbar: true,
      webPreferences: {
        preload: path.join(ROOT, 'preload', 'voice-worker-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    this.workerWin.loadFile(path.join(ROOT, 'renderer', 'voice', 'worker-host.html'));
    this.workerWin.on('closed', () => {
      this.workerWin = null;
      this.workerReady = false;
    });
  }

  destroyWorkerWindow() {
    if (this.workerWin && !this.workerWin.isDestroyed()) {
      this.workerWin.destroy();
    }
    this.workerWin = null;
    this.workerReady = false;
    this.voicePhase = 'idle';
    this._emitVoiceHUD({ state: 'idle' });
  }

  pushConfigToWorker() {
    const v = this.store.get().voice || {};
    if (!v.enabled || v.mode === 'off') {
      this.destroyWorkerWindow();
      return;
    }
    this.ensureWorkerWindow();
    if (this.workerWin && !this.workerWin.isDestroyed() && this.workerReady) {
      this.workerWin.webContents.send('voice:config', {
        enabled: Boolean(v.enabled),
        mode: v.mode || 'wake',
        wakePhrase: v.wakePhrase || 'hey pixel',
        modelId: v.modelId || 'en-us',
        micDeviceId: v.micDeviceId || 'default',
        muted: Boolean(v.muted),
        pttActive: this.pttActive,
        whisperDictation: Boolean(v.whisperDictation),
      });
    }
    this._emitVoiceHUD({ state: this.voicePhase });
  }

  toggleMute() {
    const v = this.store.get().voice || {};
    const muted = !v.muted;
    if (muted) this.tts.stop();
    this.store.update({ voice: { muted } });
    this.pushConfigToWorker();
    this.tray?.updateMenu();
    this.broadcastAll();
    this._emitVoiceHUD({ state: this.voicePhase });
    return muted;
  }

  togglePushToTalk() {
    const v = this.store.get().voice || {};
    if (!v.enabled) return;
    if (v.mode !== 'ptt') {
      // Allow shortcut to wake command listening cleanly even in wake mode
      this.ensureWorkerWindow();
      if (this.workerWin && !this.workerWin.isDestroyed() && this.workerReady) {
        this.workerWin.webContents.send('voice:command', { type: 'activate-command' });
      }
      return;
    }
    this.pttActive = !this.pttActive;
    this.ensureWorkerWindow();
    if (this.workerWin && !this.workerWin.isDestroyed() && this.workerReady) {
      this.workerWin.webContents.send('voice:command', {
        type: this.pttActive ? 'ptt-start' : 'ptt-stop',
        deviceId: v.micDeviceId || 'default',
      });
    }
  }

  async checkMicPermission() {
    if (process.platform === 'darwin') {
      const status = systemPreferences.getMediaAccessStatus('microphone');
      if (status === 'not-determined') {
        const granted = await systemPreferences.askForMediaAccess('microphone');
        return { status: granted ? 'granted' : 'denied', granted };
      }
      return { status, granted: status === 'granted' };
    }
    return { status: 'granted', granted: true };
  }

  async openPermissionSettings(kind = 'microphone') {
    const map = PERMISSION_URLS[process.platform];
    const url = map?.[kind];
    if (!url) return { ok: false, error: 'System Settings deep links are supported on macOS and Windows.' };
    await shell.openExternal(url);
    return { ok: true };
  }

  getPublicStatus() {
    const v = this.store.get().voice || {};
    return {
      enabled: Boolean(v.enabled),
      mode: v.mode || 'wake',
      muted: Boolean(v.muted),
      modelId: v.modelId || 'en-us',
      modelInstalled: isModelInstalled(v.modelId || 'en-us'),
      models: getAllModelStatus(),
      phase: this.voicePhase,
      lastTranscript: this.lastTranscript,
      pendingConfirm: this.pendingConfirm ? { prompt: this.pendingConfirm.prompt } : null,
      workerStatus: this.lastStatus,
      appCount: this.appIndex.getApps().length,
      cheatSheet: getCommandCheatSheet(),
      platform: process.platform,
    };
  }

  _emitVoiceHUD(patch = {}) {
    const v = this.store.get().voice || {};
    this.windows.broadcastToActiveOverlay('voice:hud', {
      state: patch.state || this.voicePhase,
      muted: Boolean(v.muted),
      transcript: patch.transcript !== undefined ? patch.transcript : this.lastTranscript,
      pendingConfirm: this.pendingConfirm ? { prompt: this.pendingConfirm.prompt } : null,
    });
  }

  async replyAndShow(text, { speak = true, bubbleTitle = '' } = {}) {
    const msg = String(text || '').trim();
    if (!msg) return;
    this.parser.context.lastResponse = msg;
    const v = this.store.get().voice || {};
    this.windows.broadcastToActiveOverlay('overlay:action', {
      type: 'voice-bubble',
      title: bubbleTitle,
      text: msg,
    });
    if (speak && v.speakResponses !== false && !v.bubblesOnly && !v.muted) {
      await this.tts.speak(msg, {
        voice: v.ttsVoice || '',
        rate: v.ttsRate || 1.0,
        volume: v.ttsVolume ?? 85,
      });
    }
  }

  async handleTranscript(rawText, { source = 'voice', asrConfidence = 1.0 } = {}) {
    const v = this.store.get().voice || {};
    const text = String(rawText || '').trim();
    if (!text) return { ok: false, reason: 'Empty command' };

    this.lastTranscript = text;
    this.windows.broadcast('voice:transcript', {
      text,
      source,
      asrConfidence,
      timestamp: Date.now(),
    });

    // If waiting for yes/no confirmation on a HIGH/MEDIUM action
    if (this.pendingConfirm) {
      const parsedConfirm = this.parser.parse(text, { asrConfidence });
      if (parsedConfirm.intent === 'voice.confirm_yes') {
        return this.resolvePendingConfirmation(true);
      }
      if (parsedConfirm.intent === 'voice.confirm_no') {
        return this.resolvePendingConfirmation(false);
      }
    }

    // Immediate "stop talking" / "be quiet" bypasses threshold
    const parsed = this.parser.parse(text, {
      asrConfidence,
      macros: v.macros || [],
      bookmarks: v.bookmarks || {},
    });

    if (parsed.intent === 'voice.repeat') {
      const prev = this.parser.context.lastResponse || 'I have not said anything yet.';
      await this.replyAndShow(prev);
      return { ok: true, intent: parsed.intent, speech: prev };
    }

    if (parsed.intent === 'pet.stop_talking') {
      this.tts.stop();
      return { ok: true, intent: parsed.intent, speech: 'Stopped speaking.' };
    }

    const minConf = source === 'text' ? 0.25 : Number(v.confidenceThreshold ?? 0.52);
    if (parsed.intent === 'unknown' || parsed.confidence < minConf) {
      this.windows.broadcastToActiveOverlay('overlay:action', { type: 'voice-reaction', state: 'confused' });
      const fallbackMsg =
        parsed.intent === 'unknown'
          ? `I heard "${text}", but I didn't catch that command. Say "help" for options.`
          : `I heard "${text}" with low confidence. Please repeat that.`;
      this.history.record({
        heardText: text,
        intent: parsed.intent,
        slots: parsed.slots,
        dangerLevel: DANGER_LEVELS.LOW,
        result: 'Unrecognized or low confidence',
        ok: false,
      });
      this.broadcastAll();
      await this.replyAndShow(fallbackMsg, { bubbleTitle: `Heard: "${text}"` });
      return { ok: false, intent: parsed.intent, parsed, speech: fallbackMsg };
    }

    this._emitVoiceHUD({ state: 'thinking', transcript: text });
    this.windows.broadcastToActiveOverlay('overlay:action', { type: 'voice-reaction', state: 'thinking' });

    const validated = validateIntentAndSlots(parsed, {
      appIndex: this.appIndex,
      bookmarks: v.bookmarks || {},
      allowedIntents: this.allowedIntents,
    });

    if (!validated.ok) {
      this.windows.broadcastToActiveOverlay('overlay:action', { type: 'voice-reaction', state: 'confused' });
      this.history.record({
        heardText: text,
        intent: parsed.intent,
        slots: parsed.slots,
        dangerLevel: parsed.dangerLevel,
        result: validated.reason,
        ok: false,
      });
      this.broadcastAll();
      await this.replyAndShow(validated.reason, { bubbleTitle: 'Blocked / Not Found' });
      return { ok: false, intent: parsed.intent, parsed, speech: validated.reason };
    }

    // Check confirmation requirements
    const policy = v.confirmationLevel || 'high';
    if (needsConfirmation(validated.dangerLevel, policy)) {
      return this._askForConfirmation({
        heardText: text,
        intent: parsed.intent,
        slots: validated.slots,
        dangerLevel: validated.dangerLevel,
      });
    }

    // MEDIUM actions announce what they are about to do before running
    if (validated.dangerLevel === DANGER_LEVELS.MEDIUM) {
      const announce = this._describeAction(parsed.intent, validated.slots);
      this.windows.broadcastToActiveOverlay('overlay:action', {
        type: 'voice-bubble',
        title: 'Running Action',
        text: announce,
      });
    }

    return this._runAndRecord({
      heardText: text,
      intent: parsed.intent,
      slots: validated.slots,
      dangerLevel: validated.dangerLevel,
    });
  }

  _describeAction(intent, slots = {}) {
    if (intent === 'system.power_shutdown') return 'shut down the computer';
    if (intent === 'system.power_restart') return 'restart the computer';
    if (intent === 'system.power_sleep') return 'put the computer to sleep';
    if (intent === 'system.lock') return 'lock the screen';
    if (intent === 'apps.close') return slots.currentWindow ? 'close the current window' : `${slots.force ? 'force quit' : 'close'} ${slots.appName}`;
    if (intent === 'system.screenshot') return 'take a screenshot';
    if (intent === 'web.open') return `open ${slots.url}`;
    if (intent === 'calendar.delete_last') return 'delete the last calendar event';
    if (intent === 'macro.run') return `run macro "${slots.macro?.trigger}"`;
    return intent;
  }

  async _askForConfirmation(req) {
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    const desc = this._describeAction(req.intent, req.slots);
    const prompt = `Do you want me to ${desc}? Say yes or no.`;

    this.pendingConfirm = { ...req, prompt };
    this._emitVoiceHUD({ state: 'command_listening' });
    this.windows.broadcast('voice:confirm-pending', { prompt });

    this.pendingTimer = setTimeout(() => {
      if (this.pendingConfirm) {
        this.resolvePendingConfirmation(false, { timedOut: true });
      }
    }, 10_000);

    await this.replyAndShow(prompt, { bubbleTitle: 'Confirmation Required' });
    // Keep command listener open so user can reply yes/no immediately
    if (this.workerWin && !this.workerWin.isDestroyed() && this.workerReady) {
      this.workerWin.webContents.send('voice:command', { type: 'activate-command' });
    }
    return { ok: true, pendingConfirmation: true, prompt };
  }

  async resolvePendingConfirmation(confirmed, { timedOut = false } = {}) {
    if (!this.pendingConfirm) return { ok: false };
    const req = this.pendingConfirm;
    this.pendingConfirm = null;
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    this._emitVoiceHUD({ state: this.voicePhase });
    this.windows.broadcast('voice:confirm-pending', null);

    if (!confirmed) {
      const msg = timedOut ? 'Confirmation timed out. Cancelled.' : 'Cancelled.';
      this.history.record({
        heardText: req.heardText,
        intent: req.intent,
        slots: req.slots,
        dangerLevel: req.dangerLevel,
        result: msg,
        ok: false,
      });
      this.broadcastAll();
      await this.replyAndShow(msg, { bubbleTitle: 'Cancelled' });
      return { ok: false, cancelled: true, speech: msg };
    }

    return this._runAndRecord(req);
  }

  async _runAndRecord({ heardText, intent, slots, dangerLevel }) {
    const res = await executeAllowedIntent(intent, slots, {
      store: this.store,
      windows: this.windows,
      timers: this.timers,
      calendar: this.calendar,
      tts: this.tts,
      appIndex: this.appIndex,
      parser: this.parser,
      broadcastAll: this.broadcastAll,
      validate: (p) =>
        validateIntentAndSlots(p, {
          appIndex: this.appIndex,
          bookmarks: this.store.get().voice?.bookmarks || {},
          allowedIntents: this.allowedIntents,
        }),
    });

    this.history.record({
      heardText,
      intent,
      slots,
      dangerLevel,
      result: res.speech || res.bubble || (res.ok ? 'Done' : 'Failed'),
      ok: res.ok,
      undoAction: res.undoAction || null,
    });
    this.broadcastAll();

    if (!res.silent && (res.speech || res.bubble)) {
      await this.replyAndShow(res.speech || res.bubble, {
        speak: Boolean(res.speech),
        bubbleTitle: heardText ? `Heard: "${heardText}"` : '',
      });
    }
    return { ok: res.ok, intent, slots, speech: res.speech };
  }

  async undoHistoryEntry(id) {
    const list = this.history.list();
    const item = list.find((x) => x.id === id);
    if (!item || !item.undoAction || item.undone) {
      return { ok: false, speech: 'No undoable action for this entry.' };
    }
    const res = await executeUndoAction(item.undoAction, {
      store: this.store,
      timers: this.timers,
      calendar: this.calendar,
      broadcastAll: this.broadcastAll,
    });
    if (res.ok) {
      this.history.markUndone(id);
      this.broadcastAll();
      await this.replyAndShow(res.speech);
    }
    return res;
  }

  async downloadVoiceModel(modelId) {
    try {
      const result = await downloadModel(modelId, (progress) => {
        this.windows.broadcast('voice:download-progress', progress);
      });
      this.store.update({ voice: { modelId } });
      this.broadcastAll();
      if (this.workerWin && !this.workerWin.isDestroyed() && this.workerReady) {
        const v = this.store.get().voice || {};
        this.workerWin.webContents.send('voice:command', {
          type: 'reload-model',
          config: { ...v, modelId, pttActive: this.pttActive },
        });
      }
      this.windows.broadcast('voice:status', this.getPublicStatus());
      return result;
    } catch (err) {
      this.windows.broadcast('voice:download-progress', {
        modelId,
        phase: 'error',
        percent: 0,
        message: err.message,
      });
      return { ok: false, error: err.message };
    }
  }

  destroy() {
    this.tts.stop();
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.destroyWorkerWindow();
  }
}

module.exports = { VoiceManager };
