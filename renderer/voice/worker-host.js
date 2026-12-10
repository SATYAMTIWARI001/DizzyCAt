/**
 * PixelPaw — Background Voice Recognizer Host
 * Runs inside a hidden lightweight BrowserWindow (`show: false`, no WebGL) so
 * continuous microphone capture & Vosk WASM recognition never drop the 3D pet below 30 FPS.
 */

import { MicCapture } from './mic-capture.js';
import { OfflineRecognizer } from './recognizer.js';

const bridge = window.pixelpawVoiceWorker;

let currentModelId = null;
let lastLevelSent = 0;

const recognizer = new OfflineRecognizer({
  onStatus: (status) => bridge?.sendStatus(status),
  onState: (phase) => bridge?.sendPhase(phase),
  onPartial: (partial) => bridge?.sendPartial(partial),
  onWakeWord: (phrase) => bridge?.sendWakeWord(phrase),
  onTranscript: (payload) => bridge?.sendTranscript(payload),
  onError: (msg) => bridge?.sendStatus({ ready: false, error: msg }),
});

const mic = new MicCapture({
  workletUrl: './audio-worklet.js',
  onAudio: (pcm, sr) => recognizer.feedAudio(pcm, sr),
  onLevel: (rms) => {
    const now = performance.now();
    if (now - lastLevelSent > 60) {
      lastLevelSent = now;
      bridge?.sendLevel(rms);
    }
  },
});

async function syncConfig(cfg) {
  if (!cfg) return;
  recognizer.setMuted(Boolean(cfg.muted));
  recognizer.setWhisperDictationFlag(Boolean(cfg.whisperDictation));
  mic.setMuted(Boolean(cfg.muted));

  if (!cfg.enabled || cfg.mode === 'off') {
    recognizer.setMode('off', cfg.wakePhrase);
    await mic.stop();
    bridge?.sendPhase('idle');
    return;
  }

  try {
    if (cfg.modelId && cfg.modelId !== currentModelId) {
      const archive = await bridge.getModelArchive(cfg.modelId);
      if (!archive) {
        bridge?.sendStatus({
          ready: false,
          missingModel: true,
          modelId: cfg.modelId,
          message: 'Voice not set up: speech model not downloaded yet.',
        });
        await mic.stop();
        return;
      }
      await recognizer.loadModelFromBuffer(archive);
      currentModelId = cfg.modelId;
    }

    recognizer.setMode(cfg.mode, cfg.wakePhrase);

    if (cfg.mode === 'wake' || cfg.mode === 'always') {
      await mic.start(cfg.micDeviceId || 'default');
    } else if (cfg.mode === 'ptt') {
      // In PTT mode, mic activates cleanly while shortcut is held or triggered
      if (cfg.pttActive) {
        await mic.start(cfg.micDeviceId || 'default');
        recognizer.activateCommandWindow({ persist: true });
      } else {
        recognizer.stopCommandWindow();
        await mic.stop();
      }
    }
  } catch (err) {
    const denied = /Permission|NotAllowed|denied/i.test(err.name || err.message);
    bridge?.sendStatus({
      ready: false,
      permissionDenied: denied,
      error: err.message || 'Microphone error',
    });
  }
}

if (bridge) {
  bridge.onConfig((cfg) => syncConfig(cfg));
  bridge.onTTSState((speaking) => {
    recognizer.setPausedByTTS(Boolean(speaking));
  });
  bridge.onCommand((cmd) => {
    if (cmd?.type === 'ptt-start') {
      mic.start(cmd.deviceId || 'default')
        .then(() => recognizer.activateCommandWindow({ persist: true }))
        .catch((err) => bridge.sendStatus({ ready: false, error: err.message }));
    } else if (cmd?.type === 'ptt-stop') {
      recognizer.stopCommandWindow();
      setTimeout(() => mic.stop(), 260);
    } else if (cmd?.type === 'activate-command') {
      recognizer.activateCommandWindow({ persist: false });
    } else if (cmd?.type === 'reload-model') {
      currentModelId = null;
      syncConfig(cmd.config);
    }
  });
  bridge.notifyReady();
}
