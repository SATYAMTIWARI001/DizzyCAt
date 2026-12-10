/**
 * PixelPaw — Preload Script
 * Exposes a strictly scoped, validated IPC API to the renderer process via contextBridge.
 * contextIsolation: true, nodeIntegration: false, sandbox: true.
 */

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const handler = (_event, data) => callback(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('pixelpaw', {
  getState: () => ipcRenderer.invoke('state:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),

  setIgnoreMouse: (ignore) => {
    if (typeof ignore === 'boolean') {
      ipcRenderer.send('window:set-ignore-mouse', ignore);
    }
  },

  setFocusable: (focusable) => {
    if (typeof focusable === 'boolean') {
      ipcRenderer.send('window:set-focusable', focusable);
    }
  },

  startDrag: () => ipcRenderer.send('window:drag-start'),
  moveDrag: (dx, dy) => {
    if (Number.isFinite(dx) && Number.isFinite(dy)) {
      ipcRenderer.send('window:drag-move', { dx, dy });
    }
  },
  endDrag: () => ipcRenderer.send('window:drag-end'),
  nudgeWindowX: (dx) => {
    if (Number.isFinite(dx)) {
      ipcRenderer.send('window:nudge-x', dx);
    }
  },

  addCalendarEvent: (text) => ipcRenderer.invoke('calendar:add', text),
  deleteCalendarEvent: (id) => ipcRenderer.invoke('calendar:delete', id),
  openIcsFile: (icsPath) => ipcRenderer.invoke('calendar:open-ics', icsPath),

  showNotification: (title, body) => ipcRenderer.send('notify:show', { title, body }),

  onStateUpdate: (cb) => subscribe('state:update', cb),
  onFocusCommand: (cb) => subscribe('ui:focus-command', cb),
  onOpenSettings: (cb) => subscribe('ui:open-settings', cb),
  onPetAlert: (cb) => subscribe('pet:alert', cb),
  onVisibilityChange: (cb) => subscribe('window:visibility', cb),
});
