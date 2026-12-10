/**
 * PixelPaw — Minimal Transparent Click-Through Overlay Test (`npm run test:overlay`)
 * Opens a transparent, frameless, always-on-top, click-through window across the primary
 * display with one small interactive badge so you can verify OS transparency & click-through.
 */

const { app, BrowserWindow, screen, ipcMain } = require('electron');

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-transparent-visuals');
  if (process.argv.includes('--disable-gpu')) {
    app.disableHardwareAcceleration();
  }
}

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) app.dock.hide();

  const primary = screen.getPrimaryDisplay();
  const win = new BrowserWindow({
    x: primary.bounds.x,
    y: primary.bounds.y,
    width: primary.bounds.width,
    height: primary.bounds.height,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    skipTaskbar: true,
    focusable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      contextIsolation: false,
      nodeIntegration: true,
    },
  });

  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } else {
    win.setVisibleOnAllWorkspaces(true);
  }
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });

  ipcMain.on('test:ignore', (_ev, ignore) => {
    if (!win.isDestroyed()) win.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
  });
  ipcMain.on('test:quit', () => app.quit());

  const html = `<!doctype html><html><body style="margin:0;width:100vw;height:100vh;background:transparent;overflow:hidden;font-family:system-ui;">
    <div id="pill" style="position:fixed;right:40px;bottom:48px;padding:14px 18px;border-radius:16px;background:rgba(24,27,36,0.92);color:#fff;box-shadow:0 12px 30px rgba(0,0,0,0.35);cursor:pointer;">
      <strong>PixelPaw Overlay Test</strong><br>
      <small>Desktop behind me should be clickable. Click here to quit.</small>
    </div>
    <script>
      const { ipcRenderer } = require('electron');
      const pill = document.getElementById('pill');
      window.addEventListener('mousemove', (e) => {
        const r = pill.getBoundingClientRect();
        const over = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        ipcRenderer.send('test:ignore', !over);
      });
      pill.addEventListener('click', () => ipcRenderer.send('test:quit'));
    </script></body></html>`;

  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
});
