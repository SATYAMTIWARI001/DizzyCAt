/**
 * PixelPaw — Application Launch & Close Voice Actions
 *
 * Security:
 *  - Only launches or closes applications validated in AppIndex
 *  - Uses child_process.execFile / spawn with argument arrays (shell: false)
 *  - Uses AppleScript `on run argv` on macOS so app names are never string-interpolated
 */

const { execFile, spawn } = require('child_process');
const { shell } = require('electron');

function execFileAsync(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 10000, ...opts }, (err, stdout, stderr) => {
      if (err) return reject(Object.assign(err, { stdout, stderr }));
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function classifyMacPermissionError(err) {
  const msg = `${err?.message || ''} ${err?.stderr || ''}`;
  if (/-1743|not authorized|Not authorized to send Apple events/i.test(msg)) {
    return 'macOS blocked Automation permission. Enable PixelPaw under System Settings > Privacy & Security > Automation.';
  }
  if (/accessibility|assistive/i.test(msg)) {
    return 'macOS blocked Accessibility permission. Enable PixelPaw under System Settings > Privacy & Security > Accessibility.';
  }
  return null;
}

async function openIndexedApp(app) {
  if (!app || !app.target) return { ok: false, speech: 'Application path missing.' };

  if (process.platform === 'darwin') {
    await execFileAsync('open', ['-a', app.target]);
    return { ok: true, speech: `Opening ${app.name}.` };
  }

  if (process.platform === 'win32') {
    if (app.target.toLowerCase().endsWith('.lnk')) {
      const errMsg = await shell.openPath(app.target);
      if (errMsg) throw new Error(errMsg);
    } else {
      const child = spawn(app.target, [], { detached: true, stdio: 'ignore', shell: false });
      child.unref();
    }
    return { ok: true, speech: `Opening ${app.name}.` };
  }

  // Linux: gtk-launch with .desktop id, or direct binary spawn
  if (app.desktopId) {
    try {
      const child = spawn('gtk-launch', [app.desktopId], { detached: true, stdio: 'ignore', shell: false });
      child.unref();
      return { ok: true, speech: `Opening ${app.name}.` };
    } catch {}
  }
  const child = spawn(app.processName, [], { detached: true, stdio: 'ignore', shell: false });
  child.unref();
  return { ok: true, speech: `Opening ${app.name}.` };
}

async function closeIndexedApp(app, { force = false, currentWindow = false } = {}) {
  if (currentWindow) {
    if (process.platform === 'darwin') {
      try {
        await execFileAsync('osascript', [
          '-e',
          'tell application "System Events" to keystroke "w" using command down',
        ]);
        return { ok: true, speech: 'Closed current window.' };
      } catch (err) {
        const perm = classifyMacPermissionError(err);
        return { ok: false, speech: perm || `Could not close window: ${err.message}` };
      }
    }
    if (process.platform === 'win32') {
      const ps = 'Add-Type -AssemblyName System.Windows.Forms;[System.Windows.Forms.SendKeys]::SendWait("^w")';
      await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(ps, 'utf16le').toString('base64'),
      ]);
      return { ok: true, speech: 'Closed current window.' };
    }
    try {
      await execFileAsync('xdotool', ['key', 'ctrl+w']);
      return { ok: true, speech: 'Closed current window.' };
    } catch {
      return { ok: false, speech: 'Install xdotool on Linux to close the active window by voice.' };
    }
  }

  if (!app) return { ok: false, speech: 'Which app should I close?' };

  if (process.platform === 'darwin') {
    try {
      if (force) {
        await execFileAsync('pkill', ['-9', '-x', app.processName]);
      } else {
        await execFileAsync('osascript', [
          '-e',
          'on run argv',
          '-e',
          'tell application (item 1 of argv) to quit',
          '-e',
          'end run',
          app.name,
        ]);
      }
      return { ok: true, speech: `Closing ${app.name}.` };
    } catch (err) {
      const perm = classifyMacPermissionError(err);
      return { ok: false, speech: perm || `Could not close ${app.name}.` };
    }
  }

  if (process.platform === 'win32') {
    const exe = app.processName && app.processName.endsWith('.exe') ? app.processName : `${app.name}.exe`;
    const args = force ? ['/IM', exe, '/F'] : ['/IM', exe];
    await execFileAsync('taskkill.exe', args);
    return { ok: true, speech: `Closing ${app.name}.` };
  }

  // Linux: wmctrl graceful close or pkill validated process name
  if (!force) {
    try {
      await execFileAsync('wmctrl', ['-c', app.name]);
      return { ok: true, speech: `Closing ${app.name}.` };
    } catch {}
  }
  await execFileAsync('pkill', [force ? '-KILL' : '-TERM', '-f', app.processName]);
  return { ok: true, speech: `Closing ${app.name}.` };
}

async function handleAppActions(intent, slots, ctx) {
  const { appIndex } = ctx;

  if (intent === 'apps.refresh') {
    const apps = await appIndex.refresh();
    return { ok: true, speech: `Refreshed app index! Found ${apps.length} installed apps.` };
  }

  if (intent === 'apps.open') {
    try {
      return await openIndexedApp(slots.app);
    } catch (err) {
      return { ok: false, speech: `Could not open ${slots.app?.name || 'app'}: ${err.message}` };
    }
  }

  if (intent === 'apps.close') {
    try {
      return await closeIndexedApp(slots.app, {
        force: Boolean(slots.force),
        currentWindow: Boolean(slots.currentWindow),
      });
    } catch (err) {
      return { ok: false, speech: `Could not close ${slots.app?.name || 'app'}: ${err.message}` };
    }
  }

  return null;
}

module.exports = { handleAppActions, openIndexedApp, closeIndexedApp, classifyMacPermissionError };
