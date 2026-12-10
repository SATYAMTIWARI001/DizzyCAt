/**
 * PixelPaw — Local JSON Store
 * Simple, crash-safe JSON persistence in Electron's app.getPath('userData').
 * Zero external database, zero cloud sync, 100% offline.
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_STATE = {
  petEnabled: true,
  paused: false,
  petType: 'cat',
  furPattern: 'orange_tabby',
  eyeColor: '#38b000',
  sizes: {
    cat: 100,
    dog: 100,
    bird: 100,
  },
  outfits: {
    head: null,
    face: null,
    neck: null,
    back: null,
  },
  behavior: {
    roaming: true,
    stayInOneSpot: false,
    roamArea: 'bottom', // 'bottom' | 'whole'
    activityLevel: 'normal', // 'lazy' | 'normal' | 'hyper'
    sleepMinutes: 2,
    sounds: true,
    personalityLines: true,
    fpsCap: 30, // 30 | 60
  },
  time: {
    format24h: false,
    hourlyChime: false,
  },
  settings: {
    alwaysOnTop: true,
    startAtLogin: false,
    shortcut: 'CommandOrControl+Shift+P',
    theme: 'system', // 'system' | 'light' | 'dark'
    multiMonitor: 'all', // 'all' | 'primary'
  },
  petAnchor: {
    displayId: null,
    xRatio: 0.82,
    yRatio: 1.0,
  },
  voice: {
    enabled: false,
    mode: 'wake', // 'wake' | 'ptt' | 'always' | 'off'
    wakePhrase: 'hey pixel',
    modelId: 'en-us', // 'en-us' | 'en-in' | 'hi'
    micDeviceId: 'default',
    muted: false,
    pttShortcut: 'CommandOrControl+Shift+Space',
    panicShortcut: 'CommandOrControl+Shift+M',
    ttsVoice: '',
    ttsRate: 1.0,
    ttsVolume: 85,
    speakResponses: true,
    bubblesOnly: false,
    confidenceThreshold: 0.52,
    confirmationLevel: 'high', // 'high' | 'medium' | 'all'
    whisperDictation: false,
    onboardingDone: false,
    bookmarks: {
      youtube: 'https://www.youtube.com',
      github: 'https://github.com',
      calendar: 'https://calendar.google.com',
      gmail: 'https://mail.google.com',
    },
    macros: [
      {
        id: 'macro_work',
        trigger: 'start work',
        steps: ['start a 25 minute pomodoro', 'open chrome'],
      },
    ],
  },
  lastScreenshotPath: '',
  voiceHistory: [],
  timers: [],
  events: [],
};

function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_STATE));
}

function deepMerge(target, source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return target;
  const out = { ...target };
  for (const key of Object.keys(source)) {
    const val = source[key];
    if (val && typeof val === 'object' && !Array.isArray(val) && target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
      out[key] = deepMerge(target[key], val);
    } else if (val !== undefined) {
      out[key] = val;
    }
  }
  return out;
}

class Store {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, 'pixelpaw-state.json');
    this.eventsDir = path.join(userDataPath, 'events');
    fs.mkdirSync(userDataPath, { recursive: true });
    fs.mkdirSync(this.eventsDir, { recursive: true });
    this.state = this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        const merged = deepMerge(cloneDefaults(), parsed);
        merged.timers = Array.isArray(parsed.timers) ? parsed.timers : [];
        merged.events = Array.isArray(parsed.events) ? parsed.events : [];
        return merged;
      }
    } catch (err) {
      console.warn('Could not read pixelpaw-state.json, resetting to defaults:', err.message);
    }
    return cloneDefaults();
  }

  save() {
    try {
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error('Failed to persist PixelPaw state:', err.message);
    }
  }

  get() {
    return this.state;
  }

  update(patch) {
    this.state = deepMerge(this.state, patch);
    this.save();
    return this.state;
  }

  resetDefaults() {
    const preservedEvents = this.state.events;
    this.state = cloneDefaults();
    this.state.events = preservedEvents;
    this.save();
    return this.state;
  }
}

module.exports = { Store, DEFAULT_STATE };
