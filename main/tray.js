/**
 * PixelPaw — System Tray / Menu Bar Controller
 * Provides quick access to Control Panel, Show/Hide Pet, Pause Pet, and Quit.
 */

const { Tray, Menu, nativeImage, app } = require('electron');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

class TrayManager {
  constructor(store, windows, { onStateChanged = () => {}, voice = null } = {}) {
    this.store = store;
    this.windows = windows;
    this.onStateChanged = onStateChanged;
    this.voice = voice;
    this.tray = null;
  }

  create() {
    const iconName =
      process.platform === 'darwin' ? 'tray-iconTemplate.png' : 'tray-icon.png';
    const iconPath = path.join(ROOT, 'assets', 'icons', iconName);
    const img = nativeImage.createFromPath(iconPath);
    if (process.platform === 'darwin') {
      img.setTemplateImage(true);
    }

    this.tray = new Tray(img);
    this.tray.setToolTip('PixelPaw — 3D Desktop Pet');
    this.updateMenu();

    this.tray.on('click', () => {
      if (process.platform !== 'darwin') {
        this.windows.togglePanel();
      }
    });
  }

  updateMenu() {
    if (!this.tray) return;

    const menu = Menu.buildFromTemplate([
      {
        label: 'Open Settings',
        click: () => this.windows.createOrShowPanel(),
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          this.windows.setQuitting(true);
          app.quit();
        },
      },
    ]);

    this.tray.setContextMenu(menu);
  }
}

module.exports = { TrayManager };
