/**
 * PixelPaw — Offline Vosk Speech Recognizer Wrapper
 *
 * Uses `vosk-browser` (WebAssembly inside an internal Web Worker) with an offline Blob URL
 * constructed from the locally installed model in `assets/models/vosk/`.
 *
 * Performance design:
 *  - In `wake` mode, creates a restricted grammar recognizer `[wakePhrase, "[unk]"]`
 *    and unloads the full vocabulary recognizer to minimize CPU usage.
 *  - Switches to full command recognition on wake word for up to 8s (or 1.2s post-speech silence),
 *    then automatically unloads the full recognizer and returns to wake-word mode.
 *  - Pauses ingestion immediately whenever TTS is speaking (`setPausedByTTS(true)`).
 */

export class OfflineRecognizer {
  constructor({
    onStatus = () => {},
    onState = () => {},
    onPartial = () => {},
    onTranscript = () => {},
    onWakeWord = () => {},
    onError = () => {},
  } = {}) {
    this.onStatus = onStatus;
    this.onState = onState;
    this.onPartial = onPartial;
    this.onTranscript = onTranscript;
    this.onWakeWord = onWakeWord;
    this.onError = onError;

    this.voskModule = null;
    this.model = null;
    this.blobUrl = null;
    this.wakeRecognizer = null;
    this.commandRecognizer = null;

    this.mode = 'off'; // 'off' | 'wake' | 'ptt' | 'always'
    this.wakePhrase = 'hey pixel';
    this.phase = 'idle'; // 'idle' | 'wake_listening' | 'command_listening'
    this.pausedByTTS = false;
    this.muted = false;
    this.whisperDictationEnabled = false;

    this.commandTimeout = null;
    this.silenceTimeout = null;
    this.heardSpeechInWindow = false;
    this.lastSpeechMs = 0;
  }

  async _loadVoskLibrary() {
    if (this.voskModule) return this.voskModule;
    // vosk-browser UMD bundle exposes window.Vosk
    if (window.Vosk?.createModel) {
      this.voskModule = window.Vosk;
      return this.voskModule;
    }
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '../../node_modules/vosk-browser/dist/vosk.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Could not load vosk-browser bundle'));
      document.head.appendChild(script);
    });
    if (!window.Vosk?.createModel) {
      throw new Error('Vosk WASM runtime failed to initialize');
    }
    this.voskModule = window.Vosk;
    return this.voskModule;
  }

  async loadModelFromBuffer(arrayBufferOrUint8) {
    await this.unloadModel();
    const Vosk = await this._loadVoskLibrary();

    const bytes =
      arrayBufferOrUint8 instanceof Uint8Array
        ? arrayBufferOrUint8
        : new Uint8Array(arrayBufferOrUint8);
    const blob = new Blob([bytes], { type: 'application/zip' });
    this.blobUrl = URL.createObjectURL(blob);

    this.onStatus({ ready: false, loading: true, message: 'Loading offline speech model...' });
    this.model = await Vosk.createModel(this.blobUrl, -1);
    this.onStatus({ ready: true, loading: false, message: 'Offline speech model ready' });

    this._rebuildRecognizersForMode();
  }

  async unloadModel() {
    this._clearTimers();
    this._destroyRecognizers();
    if (this.model) {
      try {
        this.model.terminate();
      } catch {}
      this.model = null;
    }
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
  }

  setMode(mode, wakePhrase = 'hey pixel') {
    this.mode = mode || 'off';
    this.wakePhrase = String(wakePhrase || 'hey pixel').trim().toLowerCase() || 'hey pixel';
    if (this.model?.ready) {
      this._rebuildRecognizersForMode();
    }
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
  }

  setPausedByTTS(flag) {
    this.pausedByTTS = Boolean(flag);
  }

  setWhisperDictationFlag(flag) {
    this.whisperDictationEnabled = Boolean(flag);
  }

  _clearTimers() {
    if (this.commandTimeout) {
      clearTimeout(this.commandTimeout);
      this.commandTimeout = null;
    }
    if (this.silenceTimeout) {
      clearTimeout(this.silenceTimeout);
      this.silenceTimeout = null;
    }
  }

  _destroyRecognizers() {
    try {
      this.wakeRecognizer?.remove();
    } catch {}
    try {
      this.commandRecognizer?.remove();
    } catch {}
    this.wakeRecognizer = null;
    this.commandRecognizer = null;
  }

  _rebuildRecognizersForMode() {
    this._clearTimers();
    this._destroyRecognizers();

    if (!this.model?.ready || this.mode === 'off') {
      this.phase = 'idle';
      this.onState('idle');
      return;
    }

    if (this.mode === 'wake') {
      this._startWakeRecognizer();
    } else if (this.mode === 'always') {
      this._startCommandRecognizer({ persist: true });
    } else if (this.mode === 'ptt') {
      this.phase = 'idle';
      this.onState('idle');
    }
  }

  _startWakeRecognizer() {
    if (!this.model?.ready) return;
    this._clearTimers();
    if (this.commandRecognizer) {
      try {
        this.commandRecognizer.remove();
      } catch {}
      this.commandRecognizer = null;
    }

    // Restricted grammar keeps CPU very low while listening only for the wake phrase
    const grammar = JSON.stringify([this.wakePhrase, '[unk]']);
    const rec = new this.model.KaldiRecognizer(16000, grammar);
    rec.on('result', (msg) => this._handleWakeOutput(msg?.result?.text || ''));
    rec.on('partialresult', (msg) => this._handleWakeOutput(msg?.result?.partial || ''));
    this.wakeRecognizer = rec;
    this.phase = 'wake_listening';
    this.onState('wake_listening');
  }

  _handleWakeOutput(text) {
    if (this.phase !== 'wake_listening' || this.pausedByTTS || this.muted) return;
    const clean = String(text || '').trim().toLowerCase();
    if (!clean || clean === '[unk]') return;
    if (clean.includes(this.wakePhrase)) {
      this.onWakeWord(this.wakePhrase);
      this.activateCommandWindow();
    }
  }

  activateCommandWindow({ persist = false } = {}) {
    if (!this.model?.ready) return;
    this._clearTimers();
    if (this.wakeRecognizer) {
      try {
        this.wakeRecognizer.remove();
      } catch {}
      this.wakeRecognizer = null;
    }

    this._startCommandRecognizer({ persist });
  }

  stopCommandWindow() {
    this._clearTimers();
    if (this.commandRecognizer) {
      try {
        this.commandRecognizer.retrieveFinalResult();
      } catch {}
    }
    if (this.mode === 'wake') {
      this._startWakeRecognizer();
    } else if (this.mode === 'ptt') {
      try {
        this.commandRecognizer?.remove();
      } catch {}
      this.commandRecognizer = null;
      this.phase = 'idle';
      this.onState('idle');
    }
  }

  _startCommandRecognizer({ persist = false } = {}) {
    if (!this.model?.ready) return;
    try {
      this.commandRecognizer?.remove();
    } catch {}

    const rec = new this.model.KaldiRecognizer(16000);
    rec.setWords(true);
    this.heardSpeechInWindow = false;
    this.lastSpeechMs = performance.now();

    rec.on('partialresult', (msg) => {
      if (this.pausedByTTS || this.muted) return;
      const partial = String(msg?.result?.partial || '').trim();
      if (partial) {
        this.heardSpeechInWindow = true;
        this.lastSpeechMs = performance.now();
        this.onPartial(partial);
        if (!persist) this._armSilenceTimer();
      }
    });

    rec.on('result', (msg) => {
      if (this.pausedByTTS || this.muted) return;
      const text = String(msg?.result?.text || '').trim();
      if (!text) return;

      // Compute average word confidence from Kaldi result words if available
      const words = Array.isArray(msg?.result?.result) ? msg.result.result : [];
      let confidence = 0.85;
      if (words.length > 0) {
        const sum = words.reduce((acc, w) => acc + (typeof w.conf === 'number' ? w.conf : 0.85), 0);
        confidence = Math.max(0, Math.min(1, sum / words.length));
      }

      this.onTranscript({ text, confidence, words, whisperEnabled: this.whisperDictationEnabled });

      if (!persist && this.mode === 'wake') {
        this._clearTimers();
        this._startWakeRecognizer();
      } else if (this.mode === 'ptt' && !persist) {
        this.stopCommandWindow();
      }
    });

    this.commandRecognizer = rec;
    this.phase = 'command_listening';
    this.onState('command_listening');

    if (!persist && this.mode === 'wake') {
      // Max 8 seconds per command window
      this.commandTimeout = setTimeout(() => {
        if (this.phase === 'command_listening' && this.mode === 'wake') {
          try {
            this.commandRecognizer?.retrieveFinalResult();
          } catch {}
          setTimeout(() => {
            if (this.mode === 'wake') this._startWakeRecognizer();
          }, 180);
        }
      }, 8000);
    }
  }

  _armSilenceTimer() {
    if (this.silenceTimeout) clearTimeout(this.silenceTimeout);
    this.silenceTimeout = setTimeout(() => {
      if (this.phase === 'command_listening' && this.heardSpeechInWindow && this.mode === 'wake') {
        try {
          this.commandRecognizer?.retrieveFinalResult();
        } catch {}
      }
    }, 1200);
  }

  feedAudio(float32Pcm, sampleRate = 16000) {
    if (!this.model?.ready || this.pausedByTTS || this.muted || this.mode === 'off') return;
    if (this.phase === 'wake_listening' && this.wakeRecognizer) {
      this.wakeRecognizer.acceptWaveformFloat(float32Pcm, sampleRate);
    } else if (this.phase === 'command_listening' && this.commandRecognizer) {
      this.commandRecognizer.acceptWaveformFloat(float32Pcm, sampleRate);
    }
  }
}
