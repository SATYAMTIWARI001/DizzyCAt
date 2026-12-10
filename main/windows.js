/**
 * PixelPaw — Window Manager
 * Manages:
 *  A) Full-display transparent, click-through, non-focus-stealing Overlay Windows
 *     (one per display, 'screen-saver' alwaysOnTop, visible on all workspaces/fullscreen)
 *  B) Normal Control Panel Window (380x560, hide-on-close so pet keeps running)
 */

const { app, BrowserWindow, screen, nativeTheme } = require('electron');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

class WindowManager {
  constructor(store, { isDev = false, testCatMode = false, onPanelVisibility = () => {} } = {}) {
    this.store = store;
    this.isDev = isDev;
    this.testCatMode = testCatMode;
    this.onPanelVisibility = onPanelVisibility;

    this.overlays = new Map(); // displayId -> { win, display, ignoreMouse, focusable, petRect }
    this.panelWin = null;
    this.activeDisplayId = null;
    this.isQuitting = false;
    this.linuxHoverTimer = null;

    this.bindDisplayEvents();
    this.startLinuxHoverRecovery();
  }

  setQuitting(flag) {
    this.isQuitting = Boolean(flag);
  }

  getTargetDisplays() {
    if (this.testCatMode) {
      return [screen.getPrimaryDisplay()];
    }
    const all = screen.getAllDisplays();
    const pref = this.store.get().settings?.multiMonitor || 'all';
    if (pref === 'primary') {
      return [screen.getPrimaryDisplay()];
    }
    return all;
  }

  computeDisplayPayload(display) {
    const b = display.bounds;
    const wa = display.workArea;
    return {
      displayId: display.id,
      bounds: { ...b },
      // Work area offsets relative to this overlay window's top-left corner
      workAreaLocal: {
        left: wa.x - b.x,
        top: wa.y - b.y,
        right: wa.x - b.x + wa.width,
        bottom: wa.y - b.y + wa.height,
        width: wa.width,
        height: wa.height,
      },
      isActive: display.id === this.activeDisplayId,
      allDisplays: screen.getAllDisplays().map((d) => ({
        id: d.id,
        bounds: d.bounds,
        workArea: d.workArea,
        primary: d.id === screen.getPrimaryDisplay().id,
      })),
    };
  }

  syncOverlays() {
    const state = this.store.get();
    if (!state.petEnabled) {
      for (const entry of this.overlays.values()) {
        if (!entry.win.isDestroyed()) entry.win.hide();
      }
      return;
    }

    const targets = this.getTargetDisplays();
    const targetIds = new Set(targets.map((d) => d.id));

    // Remove overlays for disconnected or excluded displays
    for (const [id, entry] of this.overlays.entries()) {
      if (!targetIds.has(id)) {
        if (!entry.win.isDestroyed()) entry.win.destroy();
        this.overlays.delete(id);
      }
    }

    // Ensure activeDisplayId points to a valid display
    const savedId = state.petAnchor?.displayId;
    if (!this.activeDisplayId || !targetIds.has(this.activeDisplayId)) {
      this.activeDisplayId = targetIds.has(savedId) ? savedId : screen.getPrimaryDisplay().id;
      if (!targetIds.has(this.activeDisplayId)) {
        this.activeDisplayId = targets[0]?.id ?? null;
      }
    }

    for (const display of targets) {
      const existing = this.overlays.get(display.id);
      if (existing && !existing.win.isDestroyed()) {
        existing.display = display;
        existing.win.setBounds(display.bounds, false);
        this.applyOverlayTopLevel(existing.win);
        if (!existing.win.isVisible()) existing.win.showInactive();
        existing.win.webContents.send('overlay:display-info', this.computeDisplayPayload(display));
      } else {
        this.createOverlayForDisplay(display);
      }
    }
  }

  applyOverlayTopLevel(win) {
    if (!win || win.isDestroyed()) return;
    const onTop = Boolean(this.store.get().settings?.alwaysOnTop ?? true);
    if (onTop) {
      // 'screen-saver' level floats above normal and fullscreen windows on macOS & Windows
      win.setAlwaysOnTop(true, 'screen-saver');
    } else {
      win.setAlwaysOnTop(false);
    }
  }

  createOverlayForDisplay(display) {
    if (process.platform === 'darwin' && app.dock) {
      app.dock.hide();
    }

    const win = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      transparent: true,
      frame: false,
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false, // Never steal keyboard focus except while command box is open
      enableLargerThanScreen: true,
      backgroundColor: '#00000000',
      show: false,
      webPreferences: {
        preload: path.join(ROOT, 'preload', 'overlay-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    });

    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } else {
      win.setVisibleOnAllWorkspaces(true);
    }

    this.applyOverlayTopLevel(win);
    win.setIgnoreMouseEvents(true, { forward: true });

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith('file://')) event.preventDefault();
    });

    const entry = {
      win,
      display,
      ignoreMouse: true,
      focusable: false,
      petRect: null,
    };
    this.overlays.set(display.id, entry);

    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      if (this.store.get().petEnabled) {
        win.showInactive();
      }
      win.webContents.send('overlay:display-info', this.computeDisplayPayload(display));
      if ((this.isDev || this.testCatMode) && display.id === this.activeDisplayId) {
        win.webContents.openDevTools({ mode: 'detach' });
      }
    });

    win.on('show', () => {
      win.webContents.send('overlay:visibility', true);
    });
    win.on('hide', () => {
      win.webContents.send('overlay:visibility', false);
    });
    win.on('closed', () => {
      this.overlays.delete(display.id);
    });

    win.loadFile(path.join(ROOT, 'overlay', 'index.html'));
  }

  getOverlayEntryByWebContents(webContents) {
    for (const [id, entry] of this.overlays.entries()) {
      if (!entry.win.isDestroyed() && entry.win.webContents === webContents) {
        return { displayId: id, entry };
      }
    }
    return null;
  }

  setOverlayIgnoreMouse(displayId, ignore) {
    const entry = this.overlays.get(displayId);
    if (!entry || entry.win.isDestroyed()) return;
    if (entry.focusable && ignore) return;
    entry.ignoreMouse = Boolean(ignore);
    entry.win.setIgnoreMouseEvents(entry.ignoreMouse, { forward: true });
  }

  setOverlayFocusable(displayId, focusable) {
    const entry = this.overlays.get(displayId);
    if (!entry || entry.win.isDestroyed()) return;
    entry.focusable = Boolean(focusable);
    if (entry.focusable) {
      entry.win.setIgnoreMouseEvents(false, { forward: true });
      entry.win.setFocusable(true);
      entry.win.focus();
    } else {
      if (entry.win.isFocused()) entry.win.blur();
      entry.win.setFocusable(false);
    }
  }

  updateOverlayPetRect(displayId, rect) {
    const entry = this.overlays.get(displayId);
    if (entry) entry.petRect = rect;
  }

  transferPetToDisplay({ targetDisplayId, normX, normY, facing, roamState }) {
    if (!this.overlays.has(targetDisplayId)) return;
    this.activeDisplayId = targetDisplayId;
    const state = this.store.get();
    state.petAnchor = {
      displayId: targetDisplayId,
      xRatio: normX,
      yRatio: normY,
    };
    this.store.save();

    for (const [id, entry] of this.overlays.entries()) {
      if (entry.win.isDestroyed()) continue;
      const isActive = id === targetDisplayId;
      entry.win.webContents.send('overlay:display-info', this.computeDisplayPayload(entry.display));
      if (isActive) {
        entry.win.webContents.send('overlay:pet-handoff', { normX, normY, facing, roamState });
      }
    }
  }

  focusCommandBox() {
    this.store.update({ petEnabled: true });
    this.syncOverlays();
    const targetId = this.activeDisplayId || screen.getPrimaryDisplay().id;
    const entry = this.overlays.get(targetId);
    if (!entry || entry.win.isDestroyed()) return;
    if (!entry.win.isVisible()) entry.win.showInactive();
    this.setOverlayFocusable(targetId, true);
    entry.win.webContents.send('overlay:focus-command');
  }

  // Linux X11/Wayland recovery if WM stops forwarding mousemove while ignoreMouseEvents is true
  startLinuxHoverRecovery() {
    if (process.platform !== 'linux' || this.linuxHoverTimer) return;
    this.linuxHoverTimer = setInterval(() => {
      const entry = this.overlays.get(this.activeDisplayId);
      if (!entry || entry.win.isDestroyed() || !entry.win.isVisible()) return;
      if (!entry.ignoreMouse || !entry.petRect) return;
      try {
        const cursor = screen.getCursorScreenPoint();
        const b = entry.display.bounds;
        const lx = cursor.x - b.x;
        const ly = cursor.y - b.y;
        const r = entry.petRect;
        if (lx >= r.left && lx <= r.right && ly >= r.top && ly <= r.bottom) {
          this.setOverlayIgnoreMouse(this.activeDisplayId, false);
        }
      } catch {
        // Ignore transient screen queries
      }
    }, 65);
  }

  // -------------------------------------------------------------------------
  // Control Panel Window
  // -------------------------------------------------------------------------
  createOrShowPanel(section = null) {
    if (this.panelWin && !this.panelWin.isDestroyed()) {
      if (!this.panelWin.isVisible()) this.panelWin.show();
      this.panelWin.focus();
      if (section) this.panelWin.webContents.send('panel:navigate', section);
      return;
    }

    const themePref = this.store.get().settings?.theme || 'system';
    const isDark =
      themePref === 'dark' || (themePref === 'system' && nativeTheme.shouldUseDarkColors);

    this.panelWin = new BrowserWindow({
      width: 380,
      height: 560,
      minWidth: 350,
      minHeight: 480,
      resizable: true,
      maximizable: false,
      fullscreenable: false,
      title: 'PixelPaw Settings',
      icon: path.join(ROOT, 'assets', 'icons', 'icon.png'),
      backgroundColor: isDark ? '#15171e' : '#f6f7fb',
      show: false,
      webPreferences: {
        preload: path.join(ROOT, 'preload', 'panel-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    });

    this.panelWin.setMenuBarVisibility(false);
    this.panelWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.panelWin.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith('file://')) event.preventDefault();
    });

    this.panelWin.once('ready-to-show', () => {
      if (this.panelWin && !this.panelWin.isDestroyed()) {
        this.panelWin.show();
        if (section) this.panelWin.webContents.send('panel:navigate', section);
      }
    });

    // Closing the control panel hides it so the desktop pet keeps running
    this.panelWin.on('close', (event) => {
      if (!this.isQuitting) {
        event.preventDefault();
        this.panelWin.hide();
        this.onPanelVisibility(false);
      }
    });

    this.panelWin.on('show', () => this.onPanelVisibility(true));
    this.panelWin.on('hide', () => this.onPanelVisibility(false));

    this.panelWin.loadFile(path.join(ROOT, 'panel', 'index.html'));
  }

  togglePanel() {
    if (!this.panelWin || this.panelWin.isDestroyed() || !this.panelWin.isVisible()) {
      this.createOrShowPanel();
    } else {
      this.panelWin.hide();
    }
  }

  isPanelSender(webContents) {
    return Boolean(this.panelWin && !this.panelWin.isDestroyed() && this.panelWin.webContents === webContents);
  }

  isValidAnySender(webContents) {
    return Boolean(this.getOverlayEntryByWebContents(webContents) || this.isPanelSender(webContents));
  }

  broadcast(channel, payload) {
    for (const entry of this.overlays.values()) {
      if (!entry.win.isDestroyed()) {
        entry.win.webContents.send(channel, payload);
      }
    }
    if (this.panelWin && !this.panelWin.isDestroyed()) {
      this.panelWin.webContents.send(channel, payload);
    }
  }

  broadcastToActiveOverlay(channel, payload) {
    const entry = this.overlays.get(this.activeDisplayId);
    if (entry && !entry.win.isDestroyed()) {
      entry.win.webContents.send(channel, payload);
    }
  }

  bindDisplayEvents() {
    const refresh = () => this.syncOverlays();
    screen.on('display-added', refresh);
    screen.on('display-removed', refresh);
    screen.on('display-metrics-changed', refresh);
  }

  destroy() {
    if (this.linuxHoverTimer) {
      clearInterval(this.linuxHoverTimer);
      this.linuxHoverTimer = null;
    }
  }
}

module.exports = { WindowManager };
