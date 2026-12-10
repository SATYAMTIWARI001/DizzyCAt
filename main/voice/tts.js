/**
 * PixelPaw — Offline OS-Native Text-to-Speech (TTS)
 *
 * Uses zero cloud APIs:
 *  - macOS: `/usr/bin/say` (-v voice, -r rate)
 *  - Windows: PowerShell `System.Speech.Synthesis.SpeechSynthesizer` via `-EncodedCommand`
 *    (UTF-16LE Base64 so spoken text NEVER enters a shell string)
 *  - Linux: `espeak-ng` or `spd-say` (detected at runtime, with friendly install hint)
 *
 * Emits `started` / `finished` events so:
 *  1. The speech recognizer pauses automatically while the cat is speaking (no self-triggering)
 *  2. The 3D pet plays its talking animation exactly while TTS audio plays
 */

const { execFile, spawn } = require('child_process');
const EventEmitter = require('events');

function execFileAsync(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 10000, ...opts }, (err, stdout, stderr) => {
      if (err) return reject(Object.assign(err, { stdout, stderr }));
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

class OfflineTTS extends EventEmitter {
  constructor() {
    super();
    this.queue = [];
    this.activeChild = null;
    this.speaking = false;
    this.linuxEngine = null; // 'espeak-ng' | 'espeak' | 'spd-say' | 'none'
    this.platform = process.platform;
  }

  async detectLinuxEngine() {
    if (this.linuxEngine) return this.linuxEngine;
    for (const bin of ['espeak-ng', 'espeak', 'spd-say']) {
      try {
        await execFileAsync('which', [bin]);
        this.linuxEngine = bin;
        return bin;
      } catch {}
    }
    this.linuxEngine = 'none';
    return 'none';
  }

  async listVoices() {
    try {
      if (this.platform === 'darwin') {
        const { stdout } = await execFileAsync('say', ['-v', '?']);
        return stdout
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            const match = line.match(/^(.+?)\s{2,}([a-z]{2}[_-][A-Z]{2})/);
            return {
              id: match ? match[1].trim() : line.split(/\s+/)[0],
              label: match ? `${match[1].trim()} (${match[2]})` : line.slice(0, 42),
            };
          })
          .slice(0, 60);
      }

      if (this.platform === 'win32') {
        const script =
          'Add-Type -AssemblyName System.Speech;' +
          '(New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | ' +
          'ForEach-Object { $_.VoiceInfo.Name }';
        const encoded = Buffer.from(script, 'utf16le').toString('base64');
        const { stdout } = await execFileAsync('powershell.exe', [
          '-NoProfile',
          '-NonInteractive',
          '-EncodedCommand',
          encoded,
        ]);
        return stdout
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((name) => ({ id: name, label: name }));
      }

      const bin = await this.detectLinuxEngine();
      if (bin === 'espeak-ng' || bin === 'espeak') {
        const { stdout } = await execFileAsync(bin, ['--voices=en']);
        const lines = stdout.split(/\r?\n/).slice(1).filter(Boolean);
        return lines.slice(0, 25).map((l) => {
          const cols = l.trim().split(/\s+/);
          return { id: cols[3] || cols[1] || 'en', label: `${cols[3] || 'Voice'} (${cols[1] || 'en'})` };
        });
      }
      return [];
    } catch {
      return [];
    }
  }

  speak(text, opts = {}) {
    const clean = String(text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 420);
    if (!clean) return Promise.resolve({ ok: true, skipped: true });

    if (opts.interrupt) {
      this.stop();
    }

    return new Promise((resolve) => {
      this.queue.push({ text: clean, opts, resolve });
      if (!this.speaking) {
        this._drain();
      }
    });
  }

  stop() {
    const pending = this.queue.splice(0);
    for (const item of pending) item.resolve({ ok: true, cancelled: true });
    if (this.activeChild) {
      try {
        this.activeChild.kill('SIGTERM');
      } catch {}
      this.activeChild = null;
    }
    if (this.speaking) {
      this.speaking = false;
      this.emit('finished', { interrupted: true });
    }
  }

  async _drain() {
    const next = this.queue.shift();
    if (!next) {
      this.speaking = false;
      return;
    }

    this.speaking = true;
    this.emit('started', { text: next.text });

    let result = { ok: true };
    try {
      result = await this._speakSingle(next.text, next.opts);
    } catch (err) {
      result = { ok: false, error: err.message };
    }

    this.activeChild = null;
    next.resolve(result);

    if (this.queue.length > 0 && this.speaking) {
      this._drain();
    } else {
      this.speaking = false;
      this.emit('finished', { text: next.text });
    }
  }

  async _speakSingle(text, opts = {}) {
    const speed = Math.max(0.5, Math.min(2.0, Number(opts.rate) || 1.0));
    const volume = Math.max(0, Math.min(100, Math.round(Number(opts.volume ?? 85))));

    if (this.platform === 'darwin') {
      const wpm = Math.round(185 * speed);
      const args = [];
      if (opts.voice && typeof opts.voice === 'string' && /^[a-zA-Z0-9 _()-]+$/.test(opts.voice)) {
        args.push('-v', opts.voice);
      }
      args.push('-r', String(wpm), text);
      return this._spawnAndWait('say', args);
    }

    if (this.platform === 'win32') {
      // Map speed 0.5..2.0 -> SAPI Rate -5..+6
      const sapiRate = Math.max(-8, Math.min(8, Math.round((speed - 1.0) * 8)));
      const textB64 = Buffer.from(text, 'utf8').toString('base64');
      const voiceName =
        opts.voice && /^[a-zA-Z0-9 _()-]+$/.test(opts.voice) ? opts.voice : '';
      const voiceB64 = Buffer.from(voiceName, 'utf8').toString('base64');

      // Pass text strictly as Base64 data decoded inside PowerShell; never interpolated into script code
      const psScript = [
        'Add-Type -AssemblyName System.Speech;',
        '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
        `$s.Volume = ${volume};`,
        `$s.Rate = ${sapiRate};`,
        `$v = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${voiceB64}'));`,
        'if ($v) { try { $s.SelectVoice($v) } catch {} };',
        `$t = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${textB64}'));`,
        '$s.Speak($t);',
      ].join(' ');

      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      return this._spawnAndWait('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        encoded,
      ]);
    }

    // Linux: espeak-ng / espeak / spd-say
    const bin = await this.detectLinuxEngine();
    if (bin === 'none') {
      return {
        ok: false,
        missingTool: true,
        error: 'No Linux TTS engine found. Install one with: sudo apt install espeak-ng',
      };
    }

    if (bin === 'espeak-ng' || bin === 'espeak') {
      const wpm = Math.round(165 * speed);
      const amp = Math.max(10, Math.min(200, Math.round(volume * 1.8)));
      const args = ['-s', String(wpm), '-a', String(amp)];
      if (opts.voice && /^[a-zA-Z0-9_+-]+$/.test(opts.voice)) {
        args.push('-v', opts.voice);
      }
      args.push('--', text);
      return this._spawnAndWait(bin, args);
    }

    // spd-say
    const spdRate = Math.max(-80, Math.min(80, Math.round((speed - 1.0) * 60)));
    return this._spawnAndWait('spd-say', ['-w', '-r', String(spdRate), '--', text]);
  }

  _spawnAndWait(cmd, args) {
    return new Promise((resolve) => {
      try {
        const child = spawn(cmd, args, { stdio: 'ignore', shell: false });
        this.activeChild = child;
        child.on('error', (err) => {
          resolve({ ok: false, error: err.message });
        });
        child.on('close', (code) => {
          resolve({ ok: code === 0, code });
        });
      } catch (err) {
        resolve({ ok: false, error: err.message });
      }
    });
  }
}

module.exports = { OfflineTTS };
