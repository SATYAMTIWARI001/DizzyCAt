/**
 * PixelPaw — Standalone Voice Debug Window (`npm run test:voice`)
 * Lets developers test live Vosk transcripts, confidence, intent parsing,
 * slot extraction, and safety validation without running the full pet overlay.
 */

const path = require('path');
const { app, BrowserWindow, ipcMain } = require('electron');
const { AppIndex } = require('../main/voice/app-index');
const { IntentParser, getAllowedIntentSet } = require('../main/voice/intent-parser');
const { validateIntentAndSlots } = require('../main/voice/safety');
const { getAllModelStatus, readModelArchiveBuffer } = require('./download-models');

const ROOT = path.resolve(__dirname, '..');

app.whenReady().then(async () => {
  const appIndex = new AppIndex();
  await appIndex.refresh();
  const parser = new IntentParser();
  const allowedIntents = getAllowedIntentSet();

  ipcMain.handle('voice-debug:model-status', () => getAllModelStatus());
  ipcMain.handle('voice-debug:get-model', (_ev, modelId) => readModelArchiveBuffer(modelId));
  ipcMain.handle('voice-debug:parse', (_ev, { text, asrConfidence }) => {
    const parsed = parser.parse(text, { asrConfidence: Number(asrConfidence) || 1.0 });
    const safety = validateIntentAndSlots(parsed, { appIndex, allowedIntents });
    return { parsed, safety };
  });

  const win = new BrowserWindow({
    width: 640,
    height: 480,
    title: 'PixelPaw Voice Debug',
    webPreferences: {
      preload: path.join(ROOT, 'preload', 'test-voice-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.loadFile(path.join(ROOT, 'renderer', 'voice', 'test-voice.html'));
});

app.on('window-all-closed', () => app.quit());
