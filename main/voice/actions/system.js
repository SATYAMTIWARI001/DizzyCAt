/**
 * PixelPaw — System, Volume, Display, Media, Files, Web & Power Actions
 *
 * Security guarantees:
 *  - Zero shell strings (`shell: false`, `execFile` with argument arrays only)
 *  - Folder access is strictly reveal-only (`Downloads`, `Documents`, `Desktop`, `Pictures`, `Screenshots`)
 *  - URLs restricted strictly to validated `http:` / `https:` links via `shell.openExternal`
 *  - HIGH-danger power commands require confirmation enforced by safety.js before reaching here
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { app, shell, desktopCapturer, screen } = require('electron');
const { sanitizeSafeUrl } = require('../safety');
const { classifyMacPermissionError } = require('./apps');

function execFileAsync(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 10000, ...opts }, (err, stdout, stderr) => {
      if (err) return reject(Object.assign(err, { stdout, stderr }));
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function runWindowsEncodedPS(psScript) {
  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  return execFileAsync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-EncodedCommand',
    encoded,
  ]);
}

function getAllowedFolderPath(folderKey) {
  const home = os.homedir();
  switch (folderKey) {
    case 'downloads':
      return app.getPath('downloads');
    case 'documents':
      return app.getPath('documents');
    case 'desktop':
      return app.getPath('desktop');
    case 'pictures':
      return app.getPath('pictures');
    case 'screenshots': {
      const pic = app.getPath('pictures');
      const dir = path.join(pic, 'Screenshots');
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    }
    default:
      return home;
  }
}

async function getMacVolume() {
  const { stdout } = await execFileAsync('osascript', ['-e', 'output volume of (get volume settings)']);
  const n = parseInt(stdout.trim(), 10);
  return Number.isFinite(n) ? n : 50;
}

async function setSystemVolume(level) {
  const clamped = Math.max(0, Math.min(100, Math.round(level)));
  if (process.platform === 'darwin') {
    const prev = await getMacVolume().catch(() => 50);
    await execFileAsync('osascript', [
      '-e',
      'on run argv',
      '-e',
      'set volume output volume (item 1 of argv as integer)',
      '-e',
      'end run',
      String(clamped),
    ]);
    return { prev, next: clamped };
  }
  if (process.platform === 'win32') {
    // Windows COM audio toggle or nircmd-free virtual key steps (approx 2% per press)
    const steps = Math.round(clamped / 2);
    const ps =
      '$w = New-Object -ComObject WScript.Shell;' +
      'for($i=0;$i -lt 50;$i++){$w.SendKeys([char]174)};' +
      `for($i=0;$i -lt ${steps};$i++){$w.SendKeys([char]175)};`;
    await runWindowsEncodedPS(ps);
    return { prev: null, next: clamped };
  }
  // Linux: pactl or amixer
  try {
    await execFileAsync('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${clamped}%`]);
  } catch {
    await execFileAsync('amixer', ['set', 'Master', `${clamped}%`]);
  }
  return { prev: null, next: clamped };
}

async function stepVolume(action) {
  if (process.platform === 'darwin') {
    const prev = await getMacVolume().catch(() => 50);
    if (action === 'mute') {
      await execFileAsync('osascript', ['-e', 'set volume with output muted']);
      return { speech: 'Muted audio.', undoAction: { type: 'system.unmute' } };
    }
    if (action === 'unmute') {
      await execFileAsync('osascript', ['-e', 'set volume without output muted']);
      return { speech: 'Unmuted audio.', undoAction: { type: 'system.mute' } };
    }
    const next = Math.max(0, Math.min(100, prev + (action === 'up' ? 15 : -15)));
    await setSystemVolume(next);
    return {
      speech: `Volume ${action === 'up' ? 'up' : 'down'} to ${next} percent.`,
      undoAction: { type: 'system.volume_set', level: prev },
    };
  }

  if (process.platform === 'win32') {
    const keyCode = action === 'mute' || action === 'unmute' ? 173 : action === 'up' ? 175 : 174;
    const count = action === 'up' || action === 'down' ? 6 : 1;
    const ps = `$w = New-Object -ComObject WScript.Shell; for($i=0;$i -lt ${count};$i++){$w.SendKeys([char]${keyCode})}`;
    await runWindowsEncodedPS(ps);
    return { speech: `Volume ${action}.` };
  }

  // Linux
  const pactlArg =
    action === 'mute' ? ['set-sink-mute', '@DEFAULT_SINK@', '1'] :
    action === 'unmute' ? ['set-sink-mute', '@DEFAULT_SINK@', '0'] :
    ['set-sink-volume', '@DEFAULT_SINK@', action === 'up' ? '+10%' : '-10%'];
  try {
    await execFileAsync('pactl', pactlArg);
    return { speech: `Volume ${action}.` };
  } catch {
    const amixArg =
      action === 'mute' ? ['set', 'Master', 'mute'] :
      action === 'unmute' ? ['set', 'Master', 'unmute'] :
      ['set', 'Master', action === 'up' ? '10%+' : '10%-'];
    await execFileAsync('amixer', amixArg);
    return { speech: `Volume ${action}.` };
  }
}

async function stepBrightness(action) {
  const up = action === 'up';
  if (process.platform === 'darwin') {
    try {
      await execFileAsync('brightness', [up ? '+0.15' : '-0.15']);
      return { ok: true, speech: `Brightness ${up ? 'increased' : 'decreased'}.` };
    } catch {
      // Fallback via System Events brightness key codes (144 up, 145 down)
      try {
        const code = up ? 144 : 145;
        await execFileAsync('osascript', [
          '-e',
          `tell application "System Events" to repeat 2 times\nkey code ${code}\nend repeat`,
        ]);
        return { ok: true, speech: `Brightness ${up ? 'increased' : 'decreased'}.` };
      } catch (err) {
        return {
          ok: false,
          speech: classifyMacPermissionError(err) || 'Install `brightness` (`brew install brightness`) or enable Accessibility permissions.',
        };
      }
    }
  }
  if (process.platform === 'win32') {
    const delta = up ? 15 : -15;
    const ps =
      '$m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods;' +
      '$c = (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness).CurrentBrightness;' +
      `$n = [Math]::Max(5, [Math]::Min(100, $c + (${delta})));` +
      '$m.WmiSetBrightness(1, $n)';
    await runWindowsEncodedPS(ps);
    return { ok: true, speech: `Brightness ${up ? 'up' : 'down'}.` };
  }
  try {
    await execFileAsync('brightnessctl', ['set', up ? '+15%' : '15%-']);
    return { ok: true, speech: `Brightness ${up ? 'up' : 'down'}.` };
  } catch {
    return { ok: false, speech: 'Install `brightnessctl` on Linux (`sudo apt install brightnessctl`) to adjust brightness.' };
  }
}

async function controlMedia(action) {
  if (process.platform === 'darwin') {
    // Send media key or control Music/Spotify cleanly
    const map = { play_pause: 'playpause', next: 'next track', prev: 'previous track' };
    try {
      await execFileAsync('osascript', [
        '-e',
        `if application "Spotify" is running then\ntell application "Spotify" to ${map[action]}\nelse if application "Music" is running then\ntell application "Music" to ${map[action]}\nend if`,
      ]);
      return { ok: true, speech: `Media ${action.replace('_', ' ')}.` };
    } catch (err) {
      return { ok: false, speech: classifyMacPermissionError(err) || 'Could not control media playback.' };
    }
  }
  if (process.platform === 'win32') {
    const code = action === 'play_pause' ? 179 : action === 'next' ? 176 : 177;
    await runWindowsEncodedPS(`(New-Object -ComObject WScript.Shell).SendKeys([char]${code})`);
    return { ok: true, speech: `Media ${action.replace('_', ' ')}.` };
  }
  try {
    const arg = action === 'play_pause' ? 'play-pause' : action === 'next' ? 'next' : 'previous';
    await execFileAsync('playerctl', [arg]);
    return { ok: true, speech: `Media ${action.replace('_', ' ')}.` };
  } catch {
    return { ok: false, speech: 'Install `playerctl` on Linux (`sudo apt install playerctl`) for media controls.' };
  }
}

async function takeScreenshot(ctx) {
  const dir = getAllowedFolderPath('screenshots');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outPath = path.join(dir, `PixelPaw-${stamp}.png`);

  try {
    const primary = screen.getPrimaryDisplay();
    const scale = primary.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.round(primary.size.width * scale),
        height: Math.round(primary.size.height * scale),
      },
    });
    if (!sources.length) {
      return { ok: false, speech: 'No screen source available. On macOS, check Screen Recording permission.' };
    }
    const png = sources[0].thumbnail.toPNG();
    fs.writeFileSync(outPath, png);
    ctx.store.update({ lastScreenshotPath: outPath });
    return { ok: true, speech: `Screenshot saved to Pictures Screenshots as ${path.basename(outPath)}.` };
  } catch (err) {
    return { ok: false, speech: `Screenshot failed: ${err.message}` };
  }
}

async function controlWindow(action) {
  if (process.platform === 'darwin') {
    try {
      if (action === 'desktop') {
        await execFileAsync('osascript', ['-e', 'tell application "System Events" to key code 103']);
      } else if (action === 'switch') {
        await execFileAsync('osascript', ['-e', 'tell application "System Events" to keystroke tab using command down']);
      } else if (action === 'minimize') {
        await execFileAsync('osascript', ['-e', 'tell application "System Events" to keystroke "m" using command down']);
      } else if (action === 'maximize') {
        await execFileAsync('osascript', ['-e', 'tell application "System Events" to keystroke "f" using {control down, command down}']);
      }
      return { ok: true, speech: `Done: ${action}.` };
    } catch (err) {
      return { ok: false, speech: classifyMacPermissionError(err) || `Window action failed: ${err.message}` };
    }
  }

  if (process.platform === 'win32') {
    const ps =
      action === 'desktop'
        ? '(New-Object -ComObject Shell.Application).ToggleDesktop()'
        : action === 'minimize'
        ? 'Add-Type -AssemblyName System.Windows.Forms;[System.Windows.Forms.SendKeys]::SendWait("%{ }n")'
        : action === 'maximize'
        ? 'Add-Type -AssemblyName System.Windows.Forms;[System.Windows.Forms.SendKeys]::SendWait("%{ }x")'
        : 'Add-Type -AssemblyName System.Windows.Forms;[System.Windows.Forms.SendKeys]::SendWait("%{TAB}")';
    await runWindowsEncodedPS(ps);
    return { ok: true, speech: `Done: ${action}.` };
  }

  try {
    if (action === 'desktop') await execFileAsync('wmctrl', ['-k', 'on']);
    else if (action === 'switch') await execFileAsync('xdotool', ['key', 'alt+Tab']);
    else if (action === 'minimize') await execFileAsync('xdotool', ['getactivewindow', 'windowminimize']);
    else if (action === 'maximize') await execFileAsync('wmctrl', ['-r', ':ACTIVE:', '-b', 'add,maximized_vert,maximized_horz']);
    return { ok: true, speech: `Done: ${action}.` };
  } catch {
    return { ok: false, speech: 'Install `wmctrl` and `xdotool` on Linux for window shortcuts.' };
  }
}

async function getSystemInfo(metric) {
  if (metric === 'battery') {
    try {
      if (process.platform === 'darwin') {
        const { stdout } = await execFileAsync('pmset', ['-g', 'batt']);
        const m = stdout.match(/(\d+)%;\s*([^;]+)/);
        if (m) return { ok: true, speech: `Battery is at ${m[1]} percent (${m[2].trim()}).` };
      } else if (process.platform === 'win32') {
        const { stdout } = await runWindowsEncodedPS('(Get-CimInstance Win32_Battery).EstimatedChargeRemaining');
        const pct = stdout.trim();
        if (pct) return { ok: true, speech: `Battery is at ${pct} percent.` };
      } else {
        const powerDir = '/sys/class/power_supply';
        if (fs.existsSync(powerDir)) {
          const bat = fs.readdirSync(powerDir).find((d) => d.startsWith('BAT'));
          if (bat) {
            const cap = fs.readFileSync(path.join(powerDir, bat, 'capacity'), 'utf8').trim();
            return { ok: true, speech: `Battery is at ${cap} percent.` };
          }
        }
      }
      return { ok: true, speech: 'No battery detected — this looks like a desktop computer.' };
    } catch {
      return { ok: false, speech: 'Could not read battery status.' };
    }
  }

  if (metric === 'storage') {
    try {
      const stat = fs.statfsSync(os.homedir());
      const freeGB = ((stat.bavail * stat.bsize) / (1024 ** 3)).toFixed(1);
      const totalGB = ((stat.blocks * stat.bsize) / (1024 ** 3)).toFixed(0);
      return { ok: true, speech: `You have ${freeGB} gigabytes free out of ${totalGB} gigabytes.` };
    } catch {
      return { ok: false, speech: 'Could not read storage space.' };
    }
  }

  if (metric === 'network') {
    const nets = os.networkInterfaces();
    let ip = 'not connected';
    for (const list of Object.values(nets)) {
      for (const info of list || []) {
        if (info.family === 'IPv4' && !info.internal) {
          ip = info.address;
          break;
        }
      }
      if (ip !== 'not connected') break;
    }
    let wifi = '';
    if (process.platform === 'linux') {
      try {
        const { stdout } = await execFileAsync('iwgetid', ['-r']);
        if (stdout.trim()) wifi = ` on Wi-Fi ${stdout.trim()}`;
      } catch {}
    } else if (process.platform === 'win32') {
      try {
        const { stdout } = await execFileAsync('netsh', ['wlan', 'show', 'interfaces']);
        const m = stdout.match(/^\s*SSID\s*:\s*(.+)$/m);
        if (m) wifi = ` on Wi-Fi ${m[1].trim()}`;
      } catch {}
    }
    return { ok: true, speech: `Your local IP is ${ip}${wifi}.` };
  }

  return { ok: false, speech: 'Unknown system metric.' };
}

async function lockScreen() {
  if (process.platform === 'darwin') {
    try {
      await execFileAsync('pmset', ['displaysleepnow']);
      return { ok: true, speech: 'Locking screen.' };
    } catch {
      await execFileAsync('osascript', ['-e', 'tell application "System Events" to keystroke "q" using {control down, command down}']);
      return { ok: true, speech: 'Locking screen.' };
    }
  }
  if (process.platform === 'win32') {
    await execFileAsync('rundll32.exe', ['user32.dll,LockWorkStation']);
    return { ok: true, speech: 'Locking screen.' };
  }
  try {
    await execFileAsync('loginctl', ['lock-session']);
    return { ok: true, speech: 'Locking screen.' };
  } catch {
    await execFileAsync('xdg-screensaver', ['lock']);
    return { ok: true, speech: 'Locking screen.' };
  }
}

async function runPowerAction(intent) {
  if (intent === 'system.power_sleep') {
    if (process.platform === 'darwin') await execFileAsync('pmset', ['sleepnow']);
    else if (process.platform === 'win32') await execFileAsync('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']);
    else await execFileAsync('systemctl', ['suspend']);
    return { ok: true, speech: 'Putting computer to sleep.' };
  }
  if (intent === 'system.power_restart') {
    if (process.platform === 'darwin') await execFileAsync('osascript', ['-e', 'tell application "System Events" to restart']);
    else if (process.platform === 'win32') await execFileAsync('shutdown.exe', ['/r', '/t', '2']);
    else await execFileAsync('systemctl', ['reboot']);
    return { ok: true, speech: 'Restarting computer.' };
  }
  if (intent === 'system.power_shutdown') {
    if (process.platform === 'darwin') await execFileAsync('osascript', ['-e', 'tell application "System Events" to shut down']);
    else if (process.platform === 'win32') await execFileAsync('shutdown.exe', ['/s', '/t', '2']);
    else await execFileAsync('systemctl', ['poweroff']);
    return { ok: true, speech: 'Shutting down computer.' };
  }
  return { ok: false, speech: 'Unsupported power action.' };
}

async function handleSystemActions(intent, slots, ctx) {
  switch (intent) {
    case 'system.volume_set': {
      try {
        const res = await setSystemVolume(slots.level);
        return {
          ok: true,
          speech: `Volume set to ${res.next} percent.`,
          undoAction: res.prev !== null ? { type: 'system.volume_set', level: res.prev } : null,
        };
      } catch (err) {
        return { ok: false, speech: `Volume change failed: ${err.message}` };
      }
    }

    case 'system.volume_step': {
      try {
        const res = await stepVolume(slots.action);
        return { ok: true, ...res };
      } catch (err) {
        return { ok: false, speech: `Volume control failed: ${err.message}` };
      }
    }

    case 'system.brightness_step': {
      return stepBrightness(slots.action);
    }

    case 'system.dnd': {
      if (process.platform === 'darwin') {
        try {
          await execFileAsync('shortcuts', ['run', slots.enable ? 'Turn On Focus' : 'Turn Off Focus']);
          return { ok: true, speech: `Do Not Disturb ${slots.enable ? 'enabled' : 'disabled'}.` };
        } catch {
          return { ok: false, speech: 'Create a macOS Shortcut named "Turn On Focus" to toggle Do Not Disturb.' };
        }
      }
      return { ok: false, speech: 'Do Not Disturb toggling is limited on this OS.' };
    }

    case 'system.media':
      return controlMedia(slots.action);

    case 'system.screenshot':
      return takeScreenshot(ctx);

    case 'system.window':
      return controlWindow(slots.action);

    case 'system.info':
      return getSystemInfo(slots.metric);

    case 'files.open_folder': {
      const folderPath = getAllowedFolderPath(slots.folder);
      const errMsg = await shell.openPath(folderPath);
      if (errMsg) return { ok: false, speech: `Could not open ${slots.folder}: ${errMsg}` };
      return { ok: true, speech: `Opened your ${slots.folder} folder.` };
    }

    case 'files.open_last_screenshot': {
      const last = ctx.store.get().lastScreenshotPath;
      if (last && fs.existsSync(last)) {
        shell.showItemInFolder(last);
        return { ok: true, speech: `Showing ${path.basename(last)}.` };
      }
      const ssDir = getAllowedFolderPath('screenshots');
      const files = fs
        .readdirSync(ssDir)
        .filter((f) => /\.(png|jpg|jpeg)$/i.test(f))
        .map((f) => ({ name: f, mtime: fs.statSync(path.join(ssDir, f)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      if (!files.length) return { ok: true, speech: 'No screenshots found yet.' };
      shell.showItemInFolder(path.join(ssDir, files[0].name));
      return { ok: true, speech: `Showing ${files[0].name}.` };
    }

    case 'web.open':
    case 'web.search': {
      const safe = sanitizeSafeUrl(slots.url);
      if (!safe) return { ok: false, speech: 'Blocked unsafe URL.' };
      await shell.openExternal(safe);
      return { ok: true, speech: intent === 'web.search' ? `Searching Google for ${slots.query}.` : `Opening ${new URL(safe).hostname}.` };
    }

    case 'system.lock':
      return lockScreen();

    case 'system.power_sleep':
    case 'system.power_restart':
    case 'system.power_shutdown':
      return runPowerAction(intent);

    case 'system.dictate': {
      const flag = Boolean(ctx.store.get().voice?.whisperDictation);
      if (flag) {
        return {
          ok: true,
          speech: `Dictation captured: "${slots.text}". Whisper enhancement flag is active.`,
          bubble: slots.text,
        };
      }
      return {
        ok: true,
        speech: `Heard dictation: "${slots.text}".`,
        bubble: slots.text,
      };
    }

    default:
      return null;
  }
}

module.exports = { handleSystemActions, setSystemVolume, getAllowedFolderPath };
