/**
 * PixelPaw — Overlay Coordinator, Speech Bubbles, Command Box, Quick Menu & Sounds
 *
 * Bridges the Electron overlay IPC (`window.pixelpawOverlay`)—or a local browser preview
 * fallback when opened outside Electron—with PetViewport & RoamController.
 */

import { PetViewport } from './pet.js';
import { RoamController } from './roam.js';
import { OUTFIT_CATALOG, SEASONAL_PRESETS } from './outfits.js';
import { VoiceOverlayUI } from '../renderer/voice/voice-ui.js';

const PERSONALITY_LINES = [
  'Stretch break? You have been typing for a while!',
  'Purr... everything looks cozy from down here.',
  'Tip: double-click me anytime for the clock!',
  'Right-click me to start a quick Pomodoro timer.',
  'Remember to sip some water!',
  'Press Cmd/Ctrl+Shift+P to open my Control Panel.',
];

// ---------------------------------------------------------------------------
// Electron IPC or Browser Preview Fallback
// ---------------------------------------------------------------------------
function createBridge() {
  if (window.pixelpawOverlay) return { isElectron: true, api: window.pixelpawOverlay };

  // Browser preview fallback (used when running `npm run dev -- --web` on port 3000)
  const LS_KEY = 'pixelpaw_preview_state_v1';
  let bc = null;
  try {
    bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('pixelpaw-preview') : null;
  } catch {}
  let memoryFallback = null;
  const listeners = new Map();
  const emit = (ev, data) => {
    for (const cb of listeners.get(ev) || []) cb(data);
  };
  const defaultState = () => ({
    petEnabled: true,
    paused: false,
    petType: 'cat',
    furPattern: 'orange_tabby',
    eyeColor: '#38b000',
    sizes: { cat: 100, dog: 100, bird: 100 },
    outfits: { head: null, face: null, neck: null, back: null },
    behavior: {
      roaming: true,
      stayInOneSpot: false,
      roamArea: 'bottom',
      activityLevel: 'normal',
      sleepMinutes: 2,
      sounds: true,
      personalityLines: true,
      fpsCap: 30,
    },
    time: { format24h: false, hourlyChime: false },
    settings: { alwaysOnTop: true, startAtLogin: false, shortcut: 'CommandOrControl+Shift+P', theme: 'system', multiMonitor: 'all' },
    voice: {
      enabled: false,
      mode: 'wake',
      wakePhrase: 'hey pixel',
      modelId: 'en-us',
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
      confirmationLevel: 'high',
      whisperDictation: false,
      onboardingDone: true,
      bookmarks: { youtube: 'https://www.youtube.com', github: 'https://github.com' },
      macros: [{ id: 'macro_work', trigger: 'start work', steps: ['start a 25 minute pomodoro', 'open chrome'] }],
    },
    voiceHistory: [],
    petAnchor: { displayId: 1, xRatio: 0.78, yRatio: 1.0 },
    timers: [],
    events: [],
  });
  const normalizeState = (saved) => {
    const def = defaultState();
    if (!saved || typeof saved !== 'object') return def;
    return {
      ...def,
      ...saved,
      sizes: { ...def.sizes, ...(saved.sizes || {}) },
      outfits: { ...def.outfits, ...(saved.outfits || {}) },
      behavior: { ...def.behavior, ...(saved.behavior || {}) },
      time: { ...def.time, ...(saved.time || {}) },
      settings: { ...def.settings, ...(saved.settings || {}) },
      voice: { ...def.voice, ...(saved.voice || {}) },
      voiceHistory: Array.isArray(saved.voiceHistory) ? saved.voiceHistory : [],
      petAnchor: { ...def.petAnchor, ...(saved.petAnchor || {}) },
      timers: Array.isArray(saved.timers) ? saved.timers : [],
      events: Array.isArray(saved.events) ? saved.events : [],
    };
  };
  const loadLocal = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
      if (saved) return normalizeState(saved);
    } catch {}
    return normalizeState(memoryFallback);
  };
  const saveLocal = (st) => {
    const normalized = normalizeState(st);
    memoryFallback = normalized;
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(normalized));
    } catch {}
    try {
      bc?.postMessage({ type: 'state', state: normalized });
    } catch {}
  };
  bc?.addEventListener('message', (e) => {
    if (e.data?.type === 'state') {
      const normalized = normalizeState(e.data.state);
      emit('state', normalized);
      emit('timers', normalized.timers);
      emit('events', normalized.events);
    } else if (e.data?.type === 'action') {
      emit('action', e.data.action);
    }
  });
  const on = (ev, cb) => {
    if (!listeners.has(ev)) listeners.set(ev, []);
    listeners.get(ev).push(cb);
    return () => {};
  };

  return {
    isElectron: false,
    api: {
      getState: async () => loadLocal(),
      updateState: async (patch) => {
        const cur = loadLocal();
        const next = {
          ...cur,
          ...patch,
          sizes: { ...cur.sizes, ...(patch.sizes || {}) },
          outfits: { ...cur.outfits, ...(patch.outfits || {}) },
          behavior: { ...cur.behavior, ...(patch.behavior || {}) },
          time: { ...cur.time, ...(patch.time || {}) },
          settings: { ...cur.settings, ...(patch.settings || {}) },
          voice: { ...cur.voice, ...(patch.voice || {}) },
        };
        saveLocal(next);
        emit('state', next);
        return next;
      },
      setIgnoreMouse: () => {},
      setFocusable: () => {},
      updatePetRect: () => {},
      saveAnchor: (anchor) => {
        const cur = loadLocal();
        cur.petAnchor = { displayId: 1, ...anchor };
        memoryFallback = cur;
        try {
          localStorage.setItem(LS_KEY, JSON.stringify(cur));
        } catch {}
      },
      transferDisplay: () => {},
      openPanel: () => {
        try {
          window.parent?.postMessage({ type: 'pixelpaw-open-panel' }, '*');
        } catch {}
      },
      togglePanel: () => {
        try {
          window.parent?.postMessage({ type: 'pixelpaw-toggle-panel' }, '*');
        } catch {}
      },
      quitApp: () => {},
      addTimer: async (seconds, label) => {
        const cur = loadLocal();
        const t = {
          id: `t_${Date.now()}`,
          label: label || 'Timer',
          totalSeconds: seconds,
          remainingMs: seconds * 1000,
          endsAt: Date.now() + seconds * 1000,
          paused: false,
        };
        cur.timers.push(t);
        saveLocal(cur);
        emit('timers', cur.timers);
        return t;
      },
      togglePauseTimer: async () => null,
      cancelTimer: async (id) => {
        const cur = loadLocal();
        cur.timers = cur.timers.filter((t) => t.id !== id);
        saveLocal(cur);
        emit('timers', cur.timers);
        return true;
      },
      addCalendarEvent: async (text) => ({ ok: false, error: 'Full calendar NLP requires Electron (`npm start`).', raw: text }),
      deleteCalendarEvent: async () => ({ ok: false }),
      showNotification: () => {},
      runVoiceCommand: async () => ({ ok: false }),
      confirmVoiceAction: async () => ({ ok: false }),
      toggleMuteMic: async () => false,
      onStateChanged: (cb) => on('state', cb),
      onDisplayInfo: () => () => {},
      onPetHandoff: () => () => {},
      onVisibility: () => () => {},
      onFocusCommand: () => () => {},
      onAlert: () => () => {},
      onTimersUpdated: (cb) => on('timers', cb),
      onEventsUpdated: (cb) => on('events', cb),
      onAction: (cb) => on('action', cb),
      onResetPosition: (cb) => on('resetPos', cb),
      onVoiceHUD: (cb) => on('voiceHud', cb),
    },
  };
}

// ---------------------------------------------------------------------------
// Duration & Command Parsers
// ---------------------------------------------------------------------------
function parseDurationSeconds(input) {
  const str = String(input || '').trim().toLowerCase();
  if (!str) return null;

  // Match compound tokens like "1h30m", "10m", "45s", "1h 15m 20s"
  const tokenRe = /(\d+)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\b/g;
  let total = 0;
  let matched = false;
  let m;
  while ((m = tokenRe.exec(str)) !== null) {
    matched = true;
    const val = Number(m[1]);
    const unit = m[2][0];
    if (unit === 'h') total += val * 3600;
    else if (unit === 'm') total += val * 60;
    else total += val;
  }
  if (matched && total > 0) return total;

  // Plain integer defaults to minutes
  const plain = str.match(/^(\d+)$/);
  if (plain) return Math.max(1, Number(plain[1]) * 60);
  return null;
}

function formatRemaining(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Audio Player (Local WAV files with graceful WebAudio fallback)
// ---------------------------------------------------------------------------
class SoundPlayer {
  constructor() {
    this.enabled = true;
    this.cache = new Map();
  }

  play(name) {
    if (!this.enabled) return;
    const file = `../assets/sounds/${name}.wav`;
    try {
      let audio = this.cache.get(name);
      if (!audio) {
        audio = new Audio(file);
        audio.volume = 0.45;
        this.cache.set(name, audio);
      }
      audio.currentTime = 0;
      audio.play().catch(() => {});
    } catch {
      // Ignore audio errors on headless/muted environments
    }
  }
}

// ---------------------------------------------------------------------------
// Speech Bubble Queue
// ---------------------------------------------------------------------------
class SpeechQueue {
  constructor(el, textEl, titleEl) {
    this.el = el;
    this.textEl = textEl;
    this.titleEl = titleEl;
    this.queue = [];
    this.current = null;
    this.timer = null;
    this.hovered = false;

    this.el.addEventListener('mouseenter', () => {
      this.hovered = true;
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
    });
    this.el.addEventListener('mouseleave', () => {
      this.hovered = false;
      if (this.current) this._scheduleHide(2200);
    });
    this.el.addEventListener('click', () => this.dismiss());
  }

  say(text, { title = '', duration = 4500, priority = false } = {}) {
    const item = { title: String(title || ''), text: String(text || ''), duration };
    if (priority) {
      this.queue.unshift(item);
      this._showNext();
    } else {
      this.queue.push(item);
      if (!this.current) this._showNext();
    }
  }

  _showNext() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const next = this.queue.shift();
    if (!next) {
      this.current = null;
      this.el.classList.add('hidden');
      return;
    }
    this.current = next;
    this.titleEl.textContent = next.title;
    this.titleEl.classList.toggle('hidden', !next.title);
    this.textEl.textContent = next.text;
    this.el.classList.remove('hidden');
    if (!this.hovered) {
      this._scheduleHide(next.duration);
    }
  }

  _scheduleHide(ms) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this._showNext(), ms);
  }

  dismiss() {
    this._showNext();
  }

  clear() {
    this.queue = [];
    this.current = null;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.el.classList.add('hidden');
  }

  isVisible() {
    return !this.el.classList.contains('hidden');
  }
}

// ---------------------------------------------------------------------------
// Main Bootstrap
// ---------------------------------------------------------------------------
async function bootstrap() {
  const { isElectron, api } = createBridge();

  const canvas = document.getElementById('pet-canvas');
  const bubbleEl = document.getElementById('speech-bubble');
  const bubbleTitleEl = document.getElementById('speech-title');
  const bubbleTextEl = document.getElementById('speech-text');
  const timerBadgeEl = document.getElementById('timer-badge');
  const quickMenuEl = document.getElementById('quick-menu');
  const commandBoxEl = document.getElementById('command-box');
  const commandInputEl = document.getElementById('command-input');
  const commandCloseEl = document.getElementById('command-close');

  const sounds = new SoundPlayer();
  const speech = new SpeechQueue(bubbleEl, bubbleTextEl, bubbleTitleEl);
  const voiceHud = new VoiceOverlayUI(document.getElementById('overlay-ui'), {
    onConfirm: (ok) => api.confirmVoiceAction(ok),
    onCancelMic: () => api.toggleMuteMic(),
  });

  const viewport = new PetViewport(canvas, { mode: 'overlay', assetsBase: '../assets' });
  let appState = await api.getState();
  let timers = appState?.timers || [];
  let events = appState?.events || [];

  const roam = new RoamController(viewport, {
    onClick: () => {
      if (Math.random() < 0.25 && appState?.behavior?.personalityLines) {
        const line = PERSONALITY_LINES[Math.floor(Math.random() * PERSONALITY_LINES.length)];
        speech.say(line, { duration: 3800 });
      }
    },
    onTapHint: (hint) => {
      speech.say(hint, { duration: 1900, priority: true });
    },
    onFiveTap: () => {
      speech.clear();
      if (typeof api.togglePanel === 'function') {
        api.togglePanel();
      } else {
        api.openPanel();
      }
    },
    onDoubleClick: () => showCurrentTime(),
    onRightClick: (cx, cy) => openQuickMenu(cx, cy),
    onSaveAnchor: (anchor) => api.saveAnchor(anchor),
    onTransferDisplay: (payload) => api.transferDisplay(payload),
    onPlaySound: (name) => sounds.play(name),
  });

  // Apply initial state
  async function syncVisualState(st) {
    if (!st) return;
    appState = st;
    sounds.enabled = Boolean(st.behavior?.sounds ?? true);
    viewport.setPaused(Boolean(st.paused));
    const size = st.sizes?.[st.petType] ?? 100;
    await viewport.setPet(st.petType || 'cat', {
      furPattern: st.furPattern || 'orange_tabby',
      eyeColor: st.eyeColor || '#38b000',
      sizePercent: size,
      outfits: st.outfits || {},
    });
    roam.updateBehavior(st.behavior || {});
    if (st.timers) timers = st.timers;
    if (st.events) events = st.events;
  }

  await syncVisualState(appState);
  roam.applyAnchorRatio(appState?.petAnchor?.xRatio ?? 0.8, appState?.petAnchor?.yRatio ?? 1.0);
  roam.enterState('idle');

  // Position anchored bubbles/badges above pet + update main's Linux hover rect
  let lastRectBroadcast = 0;
  viewport.onFrame = (dt, now) => {
    roam.update(dt, now);
    const rect = viewport.getScreenRect();
    positionFloatingUI(rect);
    renderTimerBadge(rect);
    if (now - lastRectBroadcast > 120) {
      lastRectBroadcast = now;
      api.updatePetRect({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    }
  };
  viewport.start();

  // Occasional personality phrase
  setInterval(() => {
    if (!roam.isActive || roam.asleep || appState?.paused) return;
    if (!appState?.behavior?.personalityLines) return;
    if (speech.isVisible()) return;
    if (Math.random() < 0.28) {
      const line = PERSONALITY_LINES[Math.floor(Math.random() * PERSONALITY_LINES.length)];
      speech.say(line, { duration: 4800 });
    }
  }, 55_000);

  // -------------------------------------------------------------------------
  // Floating UI Positioning
  // -------------------------------------------------------------------------
  function positionFloatingUI(rect) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const anchorX = Math.max(120, Math.min(w - 120, rect.headX));
    let topY = Math.max(16, rect.top - 12);

    if (!timerBadgeEl.classList.contains('hidden')) {
      timerBadgeEl.style.left = `${anchorX}px`;
      timerBadgeEl.style.top = `${Math.max(12, topY - 26)}px`;
      topY = Math.max(46, topY - 34);
    }

    if (!bubbleEl.classList.contains('hidden')) {
      bubbleEl.style.left = `${anchorX}px`;
      bubbleEl.style.top = `${Math.max(18, topY)}px`;
    }

    if (!commandBoxEl.classList.contains('hidden')) {
      commandBoxEl.style.left = `${Math.max(175, Math.min(w - 175, anchorX))}px`;
      commandBoxEl.style.top = `${Math.min(h - 90, Math.max(54, rect.top - 22))}px`;
    }

    voiceHud.positionNear(rect);
  }

  function renderTimerBadge() {
    if (!roam.isActive || !timers || timers.length === 0) {
      timerBadgeEl.classList.add('hidden');
      return;
    }
    const now = Date.now();
    const sorted = [...timers].sort((a, b) => {
      const remA = a.paused ? a.remainingMs : Math.max(0, a.endsAt - now);
      const remB = b.paused ? b.remainingMs : Math.max(0, b.endsAt - now);
      return remA - remB;
    });
    const first = sorted[0];
    const rem = first.paused ? first.remainingMs : Math.max(0, first.endsAt - now);
    const extra = sorted.length > 1 ? ` (+${sorted.length - 1})` : '';
    timerBadgeEl.textContent = `${first.label}: ${formatRemaining(rem)}${first.paused ? ' (paused)' : ''}${extra}`;
    timerBadgeEl.classList.remove('hidden');
  }

  timerBadgeEl.addEventListener('click', () => {
    api.openPanel('timers');
  });

  // -------------------------------------------------------------------------
  // Time, Quick Menu & Command Box
  // -------------------------------------------------------------------------
  function showCurrentTime() {
    roam.noteInteraction();
    const now = new Date();
    const hour12 = !(appState?.time?.format24h);
    const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12 });
    const dateStr = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    roam.triggerMeow();
    speech.say(`${timeStr} — ${dateStr}`, { title: 'Current Time', duration: 5000, priority: true });
  }

  function closeQuickMenu() {
    quickMenuEl.classList.add('hidden');
    updateHitIgnore(lastMouse.x, lastMouse.y);
  }

  function openQuickMenu(cx, cy) {
    closeCommandBox();
    const menuW = 196;
    const menuH = 264;
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, cx));
    const top = Math.max(8, Math.min(window.innerHeight - menuH - 8, cy - menuH * 0.5));
    quickMenuEl.style.left = `${left}px`;
    quickMenuEl.style.top = `${top}px`;

    const sleepBtn = quickMenuEl.querySelector('[data-cmd="toggle-sleep"]');
    if (sleepBtn) {
      sleepBtn.textContent = roam.asleep ? 'Wake Pet' : 'Sleep Mode';
    }

    quickMenuEl.classList.remove('hidden');
    api.setIgnoreMouse(false);
  }

  quickMenuEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-cmd]');
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    closeQuickMenu();

    if (cmd === 'time') showCurrentTime();
    else if (cmd === 'timer-5') await startQuickTimer(300, '5m Break');
    else if (cmd === 'timer-10') await startQuickTimer(600, '10m Focus');
    else if (cmd === 'timer-25') await startQuickTimer(1500, 'Pomodoro');
    else if (cmd === 'command') openCommandBox();
    else if (cmd === 'panel') api.openPanel();
    else if (cmd === 'toggle-sleep') {
      if (roam.asleep) roam.wakeUp();
      else roam.goToSleep();
    } else if (cmd === 'hide') {
      await api.updateState({ petEnabled: false });
    } else if (cmd === 'quit') {
      api.quitApp?.();
    }
  });

  async function startQuickTimer(seconds, label) {
    const created = await api.addTimer(seconds, label);
    if (created) {
      roam.triggerHappy();
      speech.say(`${label} started (${formatRemaining(seconds * 1000)})`, { title: 'Timer Set', duration: 3800, priority: true });
    }
  }

  function openCommandBox() {
    closeQuickMenu();
    roam.noteInteraction();
    commandBoxEl.classList.remove('hidden');
    const rect = viewport.getScreenRect();
    positionFloatingUI(rect);
    api.setIgnoreMouse(false);
    api.setFocusable(true);
    setTimeout(() => commandInputEl.focus(), 20);
  }

  function closeCommandBox() {
    if (commandBoxEl.classList.contains('hidden')) return;
    commandBoxEl.classList.add('hidden');
    commandInputEl.value = '';
    api.setFocusable(false);
    updateHitIgnore(lastMouse.x, lastMouse.y);
  }

  commandCloseEl.addEventListener('click', closeCommandBox);

  commandInputEl.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') {
      closeCommandBox();
      return;
    }
    if (e.key !== 'Enter') return;
    const raw = commandInputEl.value.trim();
    closeCommandBox();
    if (!raw) return;
    await runCommand(raw);
  });

  async function runCommand(raw) {
    if (isElectron && typeof api.runVoiceCommand === 'function') {
      await api.runVoiceCommand(raw);
      return;
    }

    const lower = raw.toLowerCase();

    if (lower === 'time' || lower === 'date' || lower === 'clock') {
      showCurrentTime();
      return;
    }

    if (lower === 'help' || lower === '?') {
      speech.say(
        'Try: "time", "timer 10m Tea", "add Dentist tomorrow 2pm", "agenda", "size 150", "outfit wizard_hat", "pet dog", "sleep", "wake", "panel", or "hide".',
        { title: 'Commands', duration: 8500, priority: true }
      );
      return;
    }

    if (lower === 'panel' || lower === 'settings' || lower === 'open') {
      api.openPanel('home');
      return;
    }

    if (lower === 'hide') {
      await api.updateState({ petEnabled: false });
      return;
    }

    if (lower === 'sleep' || lower === 'nap') {
      roam.goToSleep();
      speech.say('Goodnight...', { duration: 2500, priority: true });
      return;
    }

    if (lower === 'wake' || lower === 'wakeup') {
      roam.wakeUp();
      speech.say('Ready to play!', { duration: 2500, priority: true });
      return;
    }

    if (lower === 'jump') {
      roam.triggerJump();
      return;
    }

    if (lower === 'meow' || lower === 'speak') {
      roam.triggerMeow();
      speech.say('Meow!', { duration: 2200, priority: true });
      return;
    }

    if (lower === 'timers') {
      if (!timers.length) {
        speech.say('No active timers. Try "timer 25m Pomodoro".', { title: 'Timers', duration: 4000, priority: true });
      } else {
        const now = Date.now();
        const summary = timers
          .map((t) => `${t.label}: ${formatRemaining(t.paused ? t.remainingMs : Math.max(0, t.endsAt - now))}`)
          .join(' | ');
        speech.say(summary, { title: 'Active Timers', duration: 6000, priority: true });
      }
      return;
    }

    if (lower.startsWith('timer ')) {
      const rest = raw.slice(6).trim();
      const firstSpace = rest.indexOf(' ');
      const durPart = firstSpace > 0 ? rest.slice(0, firstSpace) : rest;
      const secs = parseDurationSeconds(durPart) || parseDurationSeconds(rest);
      const label = firstSpace > 0 ? rest.slice(firstSpace + 1).trim() : 'Timer';
      if (!secs) {
        speech.say('Try "timer 10m", "timer 1h30m", or "timer 45s Focus".', { title: 'Timer Help', duration: 4500, priority: true });
        return;
      }
      await startQuickTimer(secs, label || 'Timer');
      return;
    }

    if (lower === 'agenda' || lower === 'events' || lower === 'calendar') {
      const now = Date.now();
      const upcoming = events.filter((ev) => new Date(ev.startISO).getTime() >= now - 300_000).slice(0, 3);
      if (!upcoming.length) {
        speech.say('No upcoming events. Try "add Meeting tomorrow 3pm".', { title: 'Calendar', duration: 4500, priority: true });
      } else {
        const lines = upcoming.map((ev) => {
          const dt = new Date(ev.startISO).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
          return `${ev.title} (${dt})`;
        });
        speech.say(lines.join('  •  '), { title: 'Upcoming Agenda', duration: 6500, priority: true });
      }
      return;
    }

    if (lower.startsWith('add ') || lower.startsWith('remind ')) {
      const text = raw.replace(/^(add|remind)\s+/i, '').trim();
      const res = await api.addCalendarEvent(text);
      if (res?.ok) {
        roam.triggerHappy();
        const when = new Date(res.event.startISO).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        speech.say(`Saved "${res.event.title}" for ${when} (.ics opened)`, { title: 'Event Added', duration: 5500, priority: true });
      } else {
        speech.say(res?.error || 'Could not parse date/time.', { title: 'Calendar', duration: 4500, priority: true });
      }
      return;
    }

    if (lower.startsWith('size ')) {
      const num = parseInt(lower.slice(5).trim(), 10);
      if (Number.isFinite(num)) {
        const clamped = Math.max(50, Math.min(300, num));
        await api.updateState({ sizes: { [appState?.petType || 'cat']: clamped } });
        speech.say(`Size set to ${clamped}%`, { duration: 3000, priority: true });
        return;
      }
    }

    if (lower.startsWith('pet ')) {
      const p = lower.slice(4).trim();
      if (['cat', 'dog', 'bird'].includes(p)) {
        await api.updateState({ petType: p });
        roam.triggerHappy();
        speech.say(`Switched to ${p}!`, { duration: 3000, priority: true });
        return;
      }
    }

    if (lower.startsWith('outfit ')) {
      const arg = lower.slice(7).trim().replace(/\s+/g, '_');
      if (arg === 'clear' || arg === 'none') {
        await api.updateState({ outfits: { head: null, face: null, neck: null, back: null } });
        speech.say('Outfits cleared!', { duration: 2800, priority: true });
        return;
      }
      if (SEASONAL_PRESETS[arg]) {
        await api.updateState({ outfits: SEASONAL_PRESETS[arg].outfits });
        roam.triggerHappy();
        speech.say(`Equipped ${SEASONAL_PRESETS[arg].label} look!`, { duration: 3200, priority: true });
        return;
      }
      const match = OUTFIT_CATALOG.find(
        (item) => item.id === arg || item.label.toLowerCase().replace(/\s+/g, '_') === arg
      );
      if (match) {
        await api.updateState({ outfits: { [match.slot]: { id: match.id, color: match.defaultColor } } });
        roam.triggerHappy();
        speech.say(`Equipped ${match.label}!`, { duration: 3000, priority: true });
        return;
      }
      speech.say('Unknown outfit. Try wizard_hat, crown, sunglasses, scarf, cape, winter, or clear.', {
        title: 'Outfits',
        duration: 4500,
        priority: true,
      });
      return;
    }

    // Fallback: try parsing as a natural calendar event if it contains time cues, otherwise chat response
    if (/\b(today|tomorrow|at|am|pm|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}:\d{2})\b/i.test(raw)) {
      const res = await api.addCalendarEvent(raw);
      if (res?.ok) {
        roam.triggerHappy();
        const when = new Date(res.event.startISO).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        speech.say(`Saved "${res.event.title}" for ${when}`, { title: 'Event Added', duration: 5000, priority: true });
        return;
      }
    }

    roam.triggerMeow();
    speech.say(`Meow! Type "help" for commands.`, { duration: 3400, priority: true });
  }

  // -------------------------------------------------------------------------
  // Pointer Hit-Testing & Click-Through Toggle
  // -------------------------------------------------------------------------
  let lastMouse = { x: -1, y: -1 };
  let currentlyIgnoringMouse = true;

  function isPointOverVisibleUI(x, y) {
    const uiEls = [bubbleEl, timerBadgeEl, quickMenuEl, commandBoxEl];
    for (const el of uiEls) {
      if (el.classList.contains('hidden')) continue;
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
    }
    return voiceHud.isHit(x, y);
  }

  function updateHitIgnore(x, y) {
    if (roam.dragging || !commandBoxEl.classList.contains('hidden') || !quickMenuEl.classList.contains('hidden')) {
      if (currentlyIgnoringMouse) {
        currentlyIgnoringMouse = false;
        api.setIgnoreMouse(false);
      }
      return;
    }
    const over = isPointOverVisibleUI(x, y) || viewport.hitTest(x, y);
    const shouldIgnore = !over;
    if (shouldIgnore !== currentlyIgnoringMouse) {
      currentlyIgnoringMouse = shouldIgnore;
      api.setIgnoreMouse(shouldIgnore);
    }
  }

  window.addEventListener('mousemove', (e) => {
    lastMouse = { x: e.clientX, y: e.clientY };
    updateHitIgnore(e.clientX, e.clientY);
    roam.onPointerMove(e.clientX, e.clientY);
  });

  canvas.addEventListener('mousedown', (e) => {
    if (!quickMenuEl.classList.contains('hidden')) {
      closeQuickMenu();
      return;
    }
    if (viewport.hitTest(e.clientX, e.clientY)) {
      roam.onPointerDown(e);
    }
  });

  window.addEventListener('mouseup', () => {
    roam.onPointerUp();
    updateHitIgnore(lastMouse.x, lastMouse.y);
  });

  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  window.addEventListener('resize', () => {
    viewport.resize(window.innerWidth, window.innerHeight);
    roam.clampToBounds();
  });

  // -------------------------------------------------------------------------
  // Subscribe to Electron Main Events
  // -------------------------------------------------------------------------
  api.onStateChanged(async (nextState) => {
    await syncVisualState(nextState);
  });

  api.onDisplayInfo((info) => {
    roam.setDisplayInfo(info);
    if (info.isActive) {
      roam.applyAnchorRatio(appState?.petAnchor?.xRatio ?? 0.8, appState?.petAnchor?.yRatio ?? 1.0);
    }
  });

  api.onPetHandoff((payload) => {
    roam.receiveHandoff(payload);
  });

  api.onVisibility((visible) => {
    viewport.setVisible(Boolean(visible) && roam.isActive);
  });

  api.onFocusCommand(() => {
    openCommandBox();
  });

  api.onAlert((alert) => {
    if (!roam.isActive) return;
    roam.triggerAlert();
    sounds.play(alert.kind === 'chime' ? 'chime' : 'alert');
    speech.say(alert.body || alert.title, {
      title: alert.title || 'PixelPaw Alert',
      duration: 6500,
      priority: true,
    });
  });

  api.onTimersUpdated((list) => {
    timers = Array.isArray(list) ? list : [];
  });

  api.onEventsUpdated((list) => {
    events = Array.isArray(list) ? list : [];
  });

  let confusedTimer = null;

  api.onVoiceHUD((hud) => {
    if (!roam.isActive) return;
    voiceHud.setState(hud || {});
    voiceHud.positionNear(viewport.getScreenRect());
    updateHitIgnore(lastMouse.x, lastMouse.y);
  });

  api.onAction((action) => {
    if (!action || !roam.isActive) return;
    if (action.type === 'play-anim' && action.name) {
      if (action.name === 'sleep') roam.goToSleep();
      else if (action.name === 'wake') roam.wakeUp();
      else if (action.name === 'happy') roam.triggerHappy();
      else if (action.name === 'meow') roam.triggerMeow();
      else if (action.name === 'jump') roam.triggerJump();
      else roam.enterState(action.name);
    } else if (action.type === 'show-time') {
      showCurrentTime();
    } else if (action.type === 'focus-command') {
      openCommandBox();
    } else if (action.type === 'voice-reaction') {
      if (confusedTimer) {
        clearTimeout(confusedTimer);
        confusedTimer = null;
      }
      viewport.animController?.setVoiceReaction(action.state || 'idle');
      if (action.state === 'confused') {
        confusedTimer = setTimeout(() => {
          viewport.animController?.setVoiceReaction('idle');
        }, 2200);
      }
    } else if (action.type === 'voice-wake') {
      roam.noteInteraction();
      sounds.play('chime');
      viewport.animController?.setVoiceReaction('listening');
    } else if (action.type === 'voice-bubble') {
      roam.noteInteraction();
      speech.say(action.text || '', {
        title: action.title || '',
        duration: 5400,
        priority: true,
      });
    }
  });

  api.onResetPosition(() => {
    roam.applyAnchorRatio(0.8, 1.0);
    roam.wakeUp();
  });
}

bootstrap().catch((err) => {
  console.error('PixelPaw overlay bootstrap error:', err);
});
