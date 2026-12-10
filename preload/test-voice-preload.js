/**
 * PixelPaw — Preload for Voice Debug Window (`npm run test:voice`)
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pixelpawVoiceDebug', {
  getModelArchiveBuffer: (modelId) => ipcRenderer.invoke('voice-debug:get-model', modelId),
  getModelStatus: () => ipcRenderer.invoke('voice-debug:model-status'),
  parseAndValidate: (text, asrConfidence) => ipcRenderer.invoke('voice-debug:parse', { text, asrConfidence }),
});
