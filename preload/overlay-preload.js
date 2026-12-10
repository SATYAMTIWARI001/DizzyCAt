/**
 * PixelPaw — Overlay Preload Script
 * Strictly scoped IPC bridge for full-screen transparent pet overlays.
 * contextIsolation: true, nodeIntegration: false, sandbox: true.
 */

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('pixelpawOverlay', {
  getState: () => ipcRenderer.invoke('state:get'),
  updateState: (patch) => ipcRenderer.invoke('state:update', patch),

  setIgnoreMouse: (ignore) => {
    if (typeof ignore === 'boolean') ipcRenderer.send('overlay:set-ignore-mouse', ignore);
  },
  setFocusable: (focusable) => {
    if (typeof focusable === 'boolean') ipcRenderer.send('overlay:set-focusable', focusable);
  },
  updatePetRect: (rect) => ipcRenderer.send('overlay:update-pet-rect', rect),
  saveAnchor: (anchor) => ipcRenderer.send('overlay:save-anchor', anchor),
  transferDisplay: (payload) => ipcRenderer.send('overlay:transfer-display', payload),

  openPanel: (section) => ipcRenderer.send('panel:open', section),
  togglePanel: () => ipcRenderer.send('panel:toggle'),
  quitApp: () => ipcRenderer.send('app:quit'),

  addTimer: (seconds, label) => ipcRenderer.invoke('timer:add', { seconds, label }),
  togglePauseTimer: (id) => ipcRenderer.invoke('timer:toggle-pause', id),
  cancelTimer: (id) => ipcRenderer.invoke('timer:cancel', id),

  addCalendarEvent: (text) => ipcRenderer.invoke('calendar:add', text),
  deleteCalendarEvent: (id) => ipcRenderer.invoke('calendar:delete', id),

  showNotification: (title, body) => ipcRenderer.send('notify:show', { title, body }),

  runVoiceCommand: (text) => ipcRenderer.invoke('voice:run-command', { text, source: 'text' }),
  confirmVoiceAction: (confirmed) => ipcRenderer.invoke('voice:confirm', Boolean(confirmed)),
  toggleMuteMic: () => ipcRenderer.invoke('voice:toggle-mute'),

  onStateChanged: (cb) => subscribe('state:changed', cb),
  onDisplayInfo: (cb) => subscribe('overlay:display-info', cb),
  onPetHandoff: (cb) => subscribe('overlay:pet-handoff', cb),
  onVisibility: (cb) => subscribe('overlay:visibility', cb),
  onFocusCommand: (cb) => subscribe('overlay:focus-command', cb),
  onAlert: (cb) => subscribe('overlay:alert', cb),
  onTimersUpdated: (cb) => subscribe('timers:updated', cb),
  onEventsUpdated: (cb) => subscribe('events:updated', cb),
  onAction: (cb) => subscribe('overlay:action', cb),
  onResetPosition: (cb) => subscribe('overlay:reset-position', cb),
  onVoiceHUD: (cb) => subscribe('voice:hud', cb),
});
