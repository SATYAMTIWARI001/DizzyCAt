/**
 * PixelPaw — Background Voice Worker Preload
 * Context-isolated IPC bridge for the hidden Vosk recognizer window.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pixelpawVoiceWorker', {
  getModelArchive: (modelId) => ipcRenderer.invoke('voice-worker:get-model', modelId),
  notifyReady: () => ipcRenderer.send('voice-worker:ready'),
  sendStatus: (status) => ipcRenderer.send('voice-worker:status', status),
  sendPhase: (phase) => ipcRenderer.send('voice-worker:phase', phase),
  sendLevel: (rms) => ipcRenderer.send('voice-worker:level', rms),
  sendWakeWord: (phrase) => ipcRenderer.send('voice-worker:wake', phrase),
  sendPartial: (partial) => ipcRenderer.send('voice-worker:partial', partial),
  sendTranscript: (payload) => ipcRenderer.send('voice-worker:transcript', payload),

  onConfig: (cb) => ipcRenderer.on('voice:config', (_e, cfg) => cb(cfg)),
  onTTSState: (cb) => ipcRenderer.on('voice:tts-speaking', (_e, speaking) => cb(speaking)),
  onCommand: (cb) => ipcRenderer.on('voice:command', (_e, cmd) => cb(cmd)),
});
