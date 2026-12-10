/**
 * PixelPaw — Local Application Index & Fuzzy Matcher
 *
 * Scans installed applications offline on macOS, Windows, and Linux so voice
 * commands can only open or quit real, indexed applications on this machine.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const COMMON_ALIASES = {
  'google chrome': ['chrome', 'browser'],
  'visual studio code': ['vs code', 'vscode', 'code'],
  calculator: ['calc'],
  terminal: ['console', 'shell', 'iterm'],
  notepad: ['notes', 'editor'],
  spotify: ['music'],
  finder: ['files'],
  'file explorer': ['explorer', 'files'],
  'system settings': ['settings', 'preferences'],
};

function levenshtein(a, b) {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

function scoreMatch(query, candidate) {
  const q = query.trim().toLowerCase();
  const c = candidate.trim().toLowerCase();
  if (!q || !c) return 0;
  if (q === c) return 1.0;
  if (c.startsWith(q)) return 0.92;
  if (c.includes(q)) return 0.85;
  const qTokens = q.split(/\s+/);
  const cTokens = c.split(/\s+/);
  const hits = qTokens.filter((qt) => cTokens.some((ct) => ct.startsWith(qt) || levenshtein(qt, ct) <= 1)).length;
  const tokenScore = hits / Math.max(qTokens.length, cTokens.length);
  const dist = levenshtein(q, c);
  const levScore = Math.max(0, 1 - dist / Math.max(q.length, c.length, 1));
  return Math.max(tokenScore * 0.9, levScore);
}

class AppIndex {
  constructor() {
    this.apps = [];
    this.lastIndexedAt = 0;
  }

  getApps() {
    return this.apps;
  }

  async refresh() {
    const platform = process.platform;
    let found = [];
    try {
      if (platform === 'darwin') {
        found = this._scanMacApps();
      } else if (platform === 'win32') {
        found = await this._scanWindowsApps();
      } else {
        found = this._scanLinuxApps();
      }
    } catch (err) {
      console.warn('AppIndex refresh warning:', err.message);
    }

    // Deduplicate by lowercase display name
    const map = new Map();
    for (const app of found) {
      const key = app.name.toLowerCase();
      if (!map.has(key)) {
        const aliases = [...(app.aliases || [])];
        for (const [canon, extra] of Object.entries(COMMON_ALIASES)) {
          if (key === canon || key.includes(canon)) aliases.push(...extra);
        }
        map.set(key, { ...app, aliases: [...new Set(aliases)] });
      }
    }

    this.apps = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    this.lastIndexedAt = Date.now();
    return this.apps;
  }

  findBestMatch(query) {
    const clean = String(query || '')
      .toLowerCase()
      .replace(/^(the|app|application)\s+/i, '')
      .trim();
    if (!clean) return null;

    let best = null;
    let bestScore = 0;

    for (const app of this.apps) {
      const names = [app.name, ...(app.aliases || [])];
      for (const n of names) {
        const s = scoreMatch(clean, n);
        if (s > bestScore) {
          bestScore = s;
          best = app;
        }
      }
    }

    if (!best || bestScore < 0.56) return null;
    return { app: best, score: bestScore };
  }

  _scanMacApps() {
    const dirs = [
      '/Applications',
      path.join(os.homedir(), 'Applications'),
      '/System/Applications',
      '/System/Applications/Utilities',
    ];
    const results = [];
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const ent of entries) {
        if (!ent.name.endsWith('.app')) continue;
        const name = ent.name.replace(/\.app$/i, '');
        const fullPath = path.join(dir, ent.name);
        results.push({
          id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          name,
          target: fullPath,
          processName: name,
          platform: 'darwin',
        });
      }
    }
    return results;
  }

  async _scanWindowsApps() {
    const results = [
      { id: 'notepad', name: 'Notepad', target: 'notepad.exe', processName: 'notepad.exe', platform: 'win32', aliases: ['notes'] },
      { id: 'calculator', name: 'Calculator', target: 'calc.exe', processName: 'CalculatorApp.exe', platform: 'win32', aliases: ['calc'] },
      { id: 'paint', name: 'Paint', target: 'mspaint.exe', processName: 'mspaint.exe', platform: 'win32' },
      { id: 'explorer', name: 'File Explorer', target: 'explorer.exe', processName: 'explorer.exe', platform: 'win32', aliases: ['explorer', 'files'] },
    ];

    const startDirs = [
      path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      path.join(os.homedir(), 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    ];

    const walkLnk = (dir, depth = 0) => {
      if (depth > 3 || !fs.existsSync(dir)) return;
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          walkLnk(full, depth + 1);
        } else if (ent.name.toLowerCase().endsWith('.lnk')) {
          const name = ent.name.replace(/\.lnk$/i, '');
          if (/uninstall|readme|help|manual/i.test(name)) continue;
          results.push({
            id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            name,
            target: full,
            processName: `${name.replace(/\s+/g, '')}.exe`,
            platform: 'win32',
          });
        }
      }
    };
    for (const d of startDirs) walkLnk(d);

    // Also query Windows Registry App Paths safely via reg.exe
    const regPaths = [
      'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths',
      'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths',
    ];
    for (const rp of regPaths) {
      await new Promise((resolve) => {
        execFile('reg.exe', ['query', rp], { timeout: 3000 }, (err, stdout) => {
          if (!err && stdout) {
            for (const line of stdout.split(/\r?\n/)) {
              const exeName = path.basename(line.trim());
              if (exeName.toLowerCase().endsWith('.exe')) {
                const clean = exeName.replace(/\.exe$/i, '');
                results.push({
                  id: clean.toLowerCase(),
                  name: clean,
                  target: exeName,
                  processName: exeName,
                  platform: 'win32',
                });
              }
            }
          }
          resolve();
        });
      });
    }
    return results;
  }

  _scanLinuxApps() {
    const dirs = [
      '/usr/share/applications',
      '/usr/local/share/applications',
      path.join(os.homedir(), '.local', 'share', 'applications'),
      '/var/lib/snapd/desktop/applications',
      path.join(os.homedir(), '.local', 'share', 'flatpak', 'exports', 'share', 'applications'),
    ];
    const results = [];
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      let files = [];
      try {
        files = fs.readdirSync(dir);
      } catch {
        continue;
      }
      for (const file of files) {
        if (!file.endsWith('.desktop')) continue;
        const full = path.join(dir, file);
        try {
          const content = fs.readFileSync(full, 'utf8');
          if (/^NoDisplay=true/m.test(content)) continue;
          const nameMatch = content.match(/^Name=(.+)$/m);
          const execMatch = content.match(/^Exec=(.+)$/m);
          if (!nameMatch || !execMatch) continue;
          const name = nameMatch[1].trim();
          const execBin = path.basename(execMatch[1].trim().split(/\s+/)[0].replace(/^"|"$/g, ''));
          results.push({
            id: file.replace(/\.desktop$/i, ''),
            name,
            desktopId: file.replace(/\.desktop$/i, ''),
            target: full,
            processName: execBin,
            platform: 'linux',
          });
        } catch {}
      }
    }
    return results;
  }
}

module.exports = { AppIndex, levenshtein, scoreMatch };
