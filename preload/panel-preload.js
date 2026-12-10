/**
 * PixelPaw — Control Panel Preload Script
 * Strictly scoped IPC bridge for the 380x560 Control Panel window.
 * contextIsolation: true, nodeIntegration: false, sandbox: true.
 */

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('pixelpawPanel', {
  getState: () => ipcRenderer.invoke('state:get'),
  updateState: (patch) => ipcRenderer.invoke('state:update', patch),
  resetDefaults: () => ipcRenderer.invoke('state:reset'),

  dispatchPetAction: (action) => ipcRenderer.send('overlay:dispatch-action', action),
  quitApp: () => ipcRenderer.send('app:quit'),

  addTimer: (seconds, label) => ipcRenderer.invoke('timer:add', { seconds, label }),
  togglePauseTimer: (id) => ipcRenderer.invoke('timer:toggle-pause', id),
  cancelTimer: (id) => ipcRenderer.invoke('timer:cancel', id),

  addCalendarEvent: (text) => ipcRenderer.invoke('calendar:add', text),
  updateCalendarEvent: (id, patch) => ipcRenderer.invoke('calendar:update', { id, ...patch }),
  deleteCalendarEvent: (id) => ipcRenderer.invoke('calendar:delete', id),
  reexportCalendarEvent: (id) => ipcRenderer.invoke('calendar:reexport', id),

  getVoiceStatus: () => ipcRenderer.invoke('voice:status'),
  runVoiceCommand: (text) => ipcRenderer.invoke('voice:run-command', { text, source: 'text' }),
  confirmVoiceAction: (confirmed) => ipcRenderer.invoke('voice:confirm', Boolean(confirmed)),
  toggleMuteMic: () => ipcRenderer.invoke('voice:toggle-mute'),
  checkMicPermission: () => ipcRenderer.invoke('voice:check-mic-permission'),
  openPermissionSettings: (kind) => ipcRenderer.invoke('voice:open-permission', kind),
  downloadVoiceModel: (modelId) => ipcRenderer.invoke('voice:download-model', modelId),
  listTTSVoices: () => ipcRenderer.invoke('voice:list-tts-voices'),
  testTTS: (text) => ipcRenderer.invoke('voice:test-tts', text),
  stopTTS: () => ipcRenderer.invoke('voice:stop-tts'),
  refreshApps: () => ipcRenderer.invoke('voice:refresh-apps'),
  undoHistoryEntry: (id) => ipcRenderer.invoke('voice:undo-history', id),
  clearHistory: () => ipcRenderer.invoke('voice:clear-history'),

  onStateChanged: (cb) => subscribe('state:changed', cb),
  onTimersUpdated: (cb) => subscribe('timers:updated', cb),
  onEventsUpdated: (cb) => subscribe('events:updated', cb),
  onNavigate: (cb) => subscribe('panel:navigate', cb),
  onVoiceLevel: (cb) => subscribe('voice:level', cb),
  onVoiceTranscript: (cb) => subscribe('voice:transcript', cb),
  onVoicePartial: (cb) => subscribe('voice:partial', cb),
  onVoiceStatus: (cb) => subscribe('voice:status', cb),
  onVoiceDownloadProgress: (cb) => subscribe('voice:download-progress', cb),
  onVoiceConfirmPending: (cb) => subscribe('voice:confirm-pending', cb),
});
