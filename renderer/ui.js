/**
 * PixelPaw — Renderer UI & Command Controller
 * Manages speech bubbles, multi-timers, natural-language calendar commands,
 * Web Audio sound effects, right-click menu, settings panel, click-through
 * mouse forwarding, and browser-preview fallback when run outside Electron.
 */

import { PetScene } from './pet.js';

// ---------------------------------------------------------------------------
// Procedural Web Audio Synthesizer (zero external audio files)
// ---------------------------------------------------------------------------
class SoundFX {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone(freq, duration, type = 'sine', startOffset = 0, gainVal = 0.08) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(gainVal, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  happy() {
    this.playTone(587.33, 0.11, 'triangle', 0, 0.07);
    this.playTone(880.0, 0.16, 'triangle', 0.08, 0.07);
  }

  pop() {
    this.playTone(520, 0.06, 'sine', 0, 0.04);
  }

  alert() {
    this.playTone(659.25, 0.18, 'triangle', 0, 0.09);
    this.playTone(783.99, 0.18, 'triangle', 0.14, 0.09);
    this.playTone(1046.5, 0.34, 'triangle', 0.28, 0.1);
  }

  chime() {
    this.playTone(523.25, 0.35, 'sine', 0, 0.06);
    this.playTone(659.25, 0.45, 'sine', 0.22, 0.06);
  }
}

// ---------------------------------------------------------------------------
// Browser Fallback Bridge (active when opened in browser preview on port 3000)
// ---------------------------------------------------------------------------
function createWebPreviewBridge() {
  const STORAGE_KEY = 'pixelpaw_preview_state_v1';
  const defaults = {
    petType: 'cat',
    scale: 1.0,
    alwaysOnTop: true,
    startAtLogin: false,
    soundEnabled: true,
    hourlyChime: false,
    events: [],
    customPets: [],
  };

  function readLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? { ...defaults, ...JSON.parse(raw) } : { ...defaults };
    } catch {
      return { ...defaults };
    }
  }

  function writeLocal(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage quota errors
    }
  }

  // Lightweight fallback natural date parser for browser preview (Electron uses chrono-node)
  function fallbackParseDate(rawText) {
    const now = new Date();
    const lower = rawText.toLowerCase();
    let baseDate = new Date(now);
    let matched = '';

    const inMatch = lower.match(/\bin\s+(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\b/);
    if (inMatch) {
      const n = Number(inMatch[1]);
      const ms = inMatch[2].startsWith('h') ? n * 3600000 : n * 60000;
      return { date: new Date(now.getTime() + ms), matched: inMatch[0] };
    }

    if (/\btomorrow\b/.test(lower)) {
      baseDate.setDate(baseDate.getDate() + 1);
      matched = 'tomorrow';
    } else if (/\btoday\b/.test(lower)) {
      matched = 'today';
    } else {
      const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const dm = lower.match(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
      if (dm) {
        const day = Number(dm[1]);
        const month = monthNames.indexOf(dm[2]);
        baseDate = new Date(now.getFullYear(), month, day, 9, 0, 0, 0);
        if (baseDate < now) baseDate.setFullYear(baseDate.getFullYear() + 1);
        matched = dm[0];
      }
    }

    const tm = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
    if (tm && (tm[3] || tm[2] || matched)) {
      let hr = Number(tm[1]);
      const min = Number(tm[2] || 0);
      if (tm[3] === 'pm' && hr < 12) hr += 12;
      if (tm[3] === 'am' && hr === 12) hr = 0;
      if (hr >= 0 && hr <= 23 && min >= 0 && min <= 59) {
        baseDate.setHours(hr, min, 0, 0);
        if (!matched && baseDate < now) {
          baseDate.setDate(baseDate.getDate() + 1);
        }
        matched = (matched ? matched + ' ' : '') + tm[0];
        return { date: baseDate, matched };
      }
    }

    if (matched) {
      baseDate.setHours(9, 0, 0, 0);
      return { date: baseDate, matched };
    }
    return null;
  }

  return {
    isBrowserPreview: true,
    async getState() {
      return readLocal();
    },
    async updateSettings(patch) {
      const next = { ...readLocal(), ...patch };
      writeLocal(next);
      return next;
    },
    setIgnoreMouse() {},
    setFocusable() {},
    startDrag() {},
    moveDrag(dx, dy) {
      const stage = document.getElementById('pet-stage');
      if (!stage) return;
      const curX = Number(stage.dataset.tx || 0) + dx;
      const curY = Number(stage.dataset.ty || 0) + dy;
      stage.dataset.tx = String(curX);
      stage.dataset.ty = String(curY);
      stage.style.transform = `translate(${curX}px, ${curY}px)`;
    },
    endDrag() {},
    nudgeWindowX() {},
    async addCalendarEvent(text) {
      const parsed = fallbackParseDate(text);
      if (!parsed) {
        return {
          ok: false,
          error: 'Could not recognize a date/time. Try "Meeting tomorrow 3pm" or "Dentist 15 Jan 10:30".',
        };
      }
      const start = parsed.date;
      const end = new Date(start.getTime() + 3600000);
      const title =
        text
          .replace(new RegExp(parsed.matched.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '')
          .replace(/\s+/g, ' ')
          .trim() || 'PixelPaw Reminder';

      const event = {
        id: `evt_${Date.now()}`,
        title,
        startISO: start.toISOString(),
        endISO: end.toISOString(),
        icsPath: '',
      };

      const cur = readLocal();
      cur.events.push(event);
      writeLocal(cur);

      // Offer downloadable .ics in browser preview
      const pad = (n) => String(n).padStart(2, '0');
      const toICS = (d) =>
        d.getUTCFullYear() +
        pad(d.getUTCMonth() + 1) +
        pad(d.getUTCDate()) +
        'T' +
        pad(d.getUTCHours()) +
        pad(d.getUTCMinutes()) +
        pad(d.getUTCSeconds()) +
        'Z';
      const ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//PixelPaw//Web Preview//EN',
        'BEGIN:VEVENT',
        `UID:${event.id}@pixelpaw.local`,
        `DTSTAMP:${toICS(new Date())}`,
        `DTSTART:${toICS(start)}`,
        `DTEND:${toICS(end)}`,
        `SUMMARY:${title}`,
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');

      try {
        const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'event'}.ics`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch {
        // Ignore download failure
      }

      return { ok: true, event, openWarning: null };
    },
    async deleteCalendarEvent(id) {
      const cur = readLocal();
      cur.events = cur.events.filter((e) => e.id !== id);
      writeLocal(cur);
      return { ok: true };
    },
    async openIcsFile() {
      return { ok: false, error: 'ICS files open automatically in the Electron desktop app.' };
    },
    showNotification(title, body) {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body });
      }
    },
    onStateUpdate() {
      return () => {};
    },
    onFocusCommand() {
      return () => {};
    },
    onOpenSettings() {
      return () => {};
    },
    onPetAlert() {
      return () => {};
    },
    onVisibilityChange() {
      return () => {};
    },
  };
}

// ---------------------------------------------------------------------------
// Duration & Formatting Helpers
// ---------------------------------------------------------------------------
function parseDurationCommand(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;

  // Match compound durations like "1h30m", "1h 15m 20s", "10m", "45s", or bare "25" (minutes)
  const tokenRegex = /(\d+)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\b/gi;
  let totalSeconds = 0;
  let lastMatchedEnd = 0;
  let match;

  while ((match = tokenRegex.exec(raw)) !== null) {
    const val = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (unit.startsWith('h')) totalSeconds += val * 3600;
    else if (unit.startsWith('m')) totalSeconds += val * 60;
    else totalSeconds += val;
    lastMatchedEnd = tokenRegex.lastIndex;
  }

  let label = '';
  if (totalSeconds === 0) {
    const bare = raw.match(/^(\d+)(?:\s+(.*))?$/);
    if (!bare) return null;
    totalSeconds = Number(bare[1]) * 60;
    label = (bare[2] || '').trim();
  } else {
    label = raw.slice(lastMatchedEnd).trim();
  }

  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0 || totalSeconds > 24 * 3600) {
    return null;
  }

  return {
    seconds: totalSeconds,
    label: label || (totalSeconds === 25 * 60 ? 'Pomodoro' : 'Timer'),
  };
}

function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

function isSameLocalDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// ---------------------------------------------------------------------------
// App Initialization
// ---------------------------------------------------------------------------
const bridge = window.pixelpaw || createWebPreviewBridge();
const sfx = new SoundFX();

const els = {
  previewChrome: document.getElementById('preview-chrome'),
  canvas: document.getElementById('pet-canvas'),
  timersStack: document.getElementById('timers-stack'),
  bubble: document.getElementById('speech-bubble'),
  bubbleTitle: document.getElementById('bubble-title'),
  bubbleBody: document.getElementById('bubble-body'),
  bubbleClose: document.getElementById('bubble-close'),
  contextMenu: document.getElementById('context-menu'),
  customTimerToggle: document.getElementById('menu-custom-timer-toggle'),
  customTimerForm: document.getElementById('custom-timer-form'),
  customTimerInput: document.getElementById('custom-timer-input'),
  menuTime: document.getElementById('menu-time'),
  menuAgenda: document.getElementById('menu-agenda'),
  menuAddEvent: document.getElementById('menu-add-event'),
  menuCommand: document.getElementById('menu-command'),
  menuPetRow: document.getElementById('menu-pet-row'),
  menuSettings: document.getElementById('menu-settings'),
  settingsPanel: document.getElementById('settings-panel'),
  settingsClose: document.getElementById('settings-close'),
  settingPet: document.getElementById('setting-pet'),
  settingScale: document.getElementById('setting-scale'),
  settingScaleVal: document.getElementById('setting-scale-val'),
  settingOnTop: document.getElementById('setting-ontop'),
  settingLogin: document.getElementById('setting-login'),
  settingSound: document.getElementById('setting-sound'),
  settingHourly: document.getElementById('setting-hourly'),
  commandDock: document.getElementById('command-dock'),
  commandToggle: document.getElementById('command-toggle'),
  commandForm: document.getElementById('command-form'),
  commandInput: document.getElementById('command-input'),
};

if (bridge.isBrowserPreview) {
  document.body.classList.add('browser-preview');
  els.previewChrome.hidden = false;
}

let appState = {
  petType: 'cat',
  scale: 1.0,
  alwaysOnTop: true,
  startAtLogin: false,
  soundEnabled: true,
  hourlyChime: false,
  events: [],
  customPets: [],
};

let bubbleTimeout = null;
let bubblePinned = false;
let hoveringPet = false;
let hoveringUI = false;
const activeTimers = [];

let lastIgnoreSent = null;
let lastFocusableSent = false;

function isPointOverVisibleUI(clientX, clientY) {
  const candidates = [
    els.bubble,
    els.contextMenu,
    els.settingsPanel,
    els.commandDock,
    ...els.timersStack.children,
  ];
  for (const el of candidates) {
    if (!el || el.hidden) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
      return true;
    }
  }
  return false;
}

function syncMouseIgnore() {
  const modalOpen = !els.contextMenu.hidden || !els.settingsPanel.hidden || !els.commandForm.hidden;
  const shouldCapture = hoveringPet || hoveringUI || modalOpen;
  const ignore = !shouldCapture;
  if (ignore !== lastIgnoreSent) {
    lastIgnoreSent = ignore;
    bridge.setIgnoreMouse(ignore);
  }
}

function syncFocusable() {
  const needsKeyboard =
    !els.commandForm.hidden ||
    !els.customTimerForm.hidden ||
    !els.settingsPanel.hidden;
  if (needsKeyboard !== lastFocusableSent) {
    lastFocusableSent = needsKeyboard;
    bridge.setFocusable(needsKeyboard);
  }
}

// Unified mousemove hit-testing (works reliably with setIgnoreMouseEvents forward: true)
window.addEventListener('mousemove', (e) => {
  const overUI = isPointOverVisibleUI(e.clientX, e.clientY);
  const overPet = !overUI && pet.hitTest(e.clientX, e.clientY);
  if (overUI !== hoveringUI || overPet !== hoveringPet) {
    hoveringUI = overUI;
    hoveringPet = overPet;
    syncMouseIgnore();
  }
});

document.addEventListener('mouseleave', () => {
  hoveringUI = false;
  hoveringPet = false;
  syncMouseIgnore();
});

// Track mouse over any interactive UI element
document.querySelectorAll('.interactive-ui').forEach((el) => {
  el.addEventListener('pointerenter', () => {
    hoveringUI = true;
    syncMouseIgnore();
  });
  el.addEventListener('pointerleave', () => {
    hoveringUI = false;
    syncMouseIgnore();
  });
});

// ---------------------------------------------------------------------------
// Speech Bubble Helpers
// ---------------------------------------------------------------------------
function hideBubble() {
  if (bubbleTimeout) clearTimeout(bubbleTimeout);
  bubbleTimeout = null;
  bubblePinned = false;
  els.bubble.hidden = true;
  syncMouseIgnore();
}

function showBubble(title, contentBuilder, { durationMs = 7000, pinned = false } = {}) {
  if (bubbleTimeout) clearTimeout(bubbleTimeout);
  bubbleTimeout = null;
  bubblePinned = pinned;

  els.bubbleTitle.textContent = title;
  els.bubbleBody.replaceChildren();
  if (typeof contentBuilder === 'string') {
    els.bubbleBody.textContent = contentBuilder;
  } else if (typeof contentBuilder === 'function') {
    contentBuilder(els.bubbleBody);
  }

  els.bubble.classList.toggle('has-timers', activeTimers.length > 0);
  els.bubble.hidden = false;
  syncMouseIgnore();

  if (!pinned && durationMs > 0) {
    bubbleTimeout = setTimeout(() => {
      if (!hoveringUI) hideBubble();
    }, durationMs);
  }
}

els.bubbleClose.addEventListener('click', () => hideBubble());

function showTimeBubble() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const dateStr = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  sfx.pop();
  showBubble(
    'Local Time',
    (container) => {
      const main = document.createElement('div');
      main.className = 'bubble-time-main';
      main.textContent = timeStr;
      const sub = document.createElement('div');
      sub.className = 'bubble-time-sub';
      sub.textContent = dateStr;
      container.append(main, sub);
    },
    { durationMs: 6500 }
  );
}

function showAgendaBubble() {
  const today = new Date();
  const todaysEvents = (appState.events || [])
    .filter((e) => isSameLocalDay(new Date(e.startISO), today))
    .sort((a, b) => new Date(a.startISO) - new Date(b.startISO));

  sfx.pop();
  showBubble(
    "Today's Agenda",
    (container) => {
      if (todaysEvents.length === 0) {
        const empty = document.createElement('div');
        empty.textContent = 'Nothing scheduled for today. Try "add Lunch 1pm".';
        container.appendChild(empty);
        return;
      }
      const list = document.createElement('div');
      list.className = 'agenda-list';
      for (const evt of todaysEvents) {
        const row = document.createElement('div');
        row.className = 'agenda-item';

        const time = document.createElement('span');
        time.className = 'agenda-item-time';
        time.textContent = new Date(evt.startISO).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });

        const title = document.createElement('span');
        title.className = 'agenda-item-title';
        title.textContent = evt.title;
        title.title = evt.title;

        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'timer-btn';
        del.textContent = '×';
        del.title = 'Remove event';
        del.addEventListener('click', async () => {
          await bridge.deleteCalendarEvent(evt.id);
          appState.events = appState.events.filter((x) => x.id !== evt.id);
          showAgendaBubble();
        });

        row.append(time, title, del);
        list.appendChild(row);
      }
      container.appendChild(list);
    },
    { durationMs: 12000 }
  );
}

function showHelpBubble() {
  sfx.pop();
  showBubble(
    'Commands',
    (container) => {
      const lines = [
        'time — show local time & date',
        'timer 10m [name] — start countdown',
        'add Meeting tomorrow 3pm — add .ics event',
        'agenda — show today’s schedule',
        'pet cat | dog | bird — switch companion',
        'sleep / wake — rest or wake up',
      ];
      for (const line of lines) {
        const p = document.createElement('div');
        p.style.fontSize = '11.5px';
        p.style.marginBottom = '2px';
        p.textContent = line;
        container.appendChild(p);
      }
    },
    { durationMs: 11000 }
  );
}

// ---------------------------------------------------------------------------
// Multi-Timer Engine
// ---------------------------------------------------------------------------
function startTimer(seconds, label) {
  const id = `tm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  activeTimers.push({
    id,
    label: label || 'Timer',
    remainingMs: seconds * 1000,
    paused: false,
    lastTickAt: performance.now(),
  });
  sfx.pop();
  renderTimers();
  showBubble('Timer Started', `${label} (${formatCountdown(seconds * 1000)})`, { durationMs: 3200 });
}

function renderTimers() {
  els.timersStack.replaceChildren();
  els.bubble.classList.toggle('has-timers', activeTimers.length > 0);

  for (const tm of activeTimers) {
    const card = document.createElement('div');
    card.className = 'timer-card';

    const labelEl = document.createElement('span');
    labelEl.className = 'timer-label';
    labelEl.textContent = tm.label;
    labelEl.title = tm.label;

    const clockEl = document.createElement('span');
    clockEl.className = 'timer-clock';
    clockEl.textContent = formatCountdown(tm.remainingMs);

    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'timer-btn';
    pauseBtn.textContent = tm.paused ? '▶' : '❚❚';
    pauseBtn.title = tm.paused ? 'Resume' : 'Pause';
    pauseBtn.addEventListener('click', () => {
      tm.paused = !tm.paused;
      tm.lastTickAt = performance.now();
      renderTimers();
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'timer-btn';
    cancelBtn.textContent = '×';
    cancelBtn.title = 'Cancel timer';
    cancelBtn.addEventListener('click', () => {
      const idx = activeTimers.findIndex((x) => x.id === tm.id);
      if (idx >= 0) activeTimers.splice(idx, 1);
      renderTimers();
      syncMouseIgnore();
    });

    card.append(labelEl, clockEl, pauseBtn, cancelBtn);
    els.timersStack.appendChild(card);
  }
}

setInterval(() => {
  if (activeTimers.length === 0) return;
  const now = performance.now();
  const completed = [];

  for (let i = activeTimers.length - 1; i >= 0; i--) {
    const tm = activeTimers[i];
    const dt = now - tm.lastTickAt;
    tm.lastTickAt = now;
    if (tm.paused) continue;
    tm.remainingMs -= dt;
    if (tm.remainingMs <= 0) {
      completed.push(tm);
      activeTimers.splice(i, 1);
    }
  }

  renderTimers();

  for (const done of completed) {
    pet.triggerAlert(5500);
    sfx.alert();
    bridge.showNotification('Timer Finished', `${done.label} is complete!`);
    showBubble(
      'Timer Complete',
      (container) => {
        const msg = document.createElement('div');
        msg.textContent = `"${done.label}" has finished!`;
        const actions = document.createElement('div');
        actions.className = 'bubble-actions';
        const dismiss = document.createElement('button');
        dismiss.type = 'button';
        dismiss.className = 'bubble-action-btn';
        dismiss.textContent = 'Dismiss';
        dismiss.addEventListener('click', () => {
          pet.transitionTo('idle');
          hideBubble();
        });
        actions.appendChild(dismiss);
        container.append(msg, actions);
      },
      { pinned: true }
    );
  }
}, 250);

// ---------------------------------------------------------------------------
// Command Router
// ---------------------------------------------------------------------------
async function handleCommand(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) return;

  pet.wakeUp();
  const lower = input.toLowerCase();

  if (lower === 'time' || lower === 'date' || lower === 'clock') {
    showTimeBubble();
    return;
  }

  if (lower === 'agenda' || lower === 'today') {
    showAgendaBubble();
    return;
  }

  if (lower === 'help' || lower === '?') {
    showHelpBubble();
    return;
  }

  if (lower === 'settings') {
    openSettings();
    return;
  }

  if (lower === 'sleep') {
    pet.triggerSleep();
    showBubble('Goodnight', 'Taking a quick nap…', { durationMs: 2500 });
    return;
  }

  if (lower === 'wake' || lower === 'play') {
    pet.triggerHappy();
    sfx.happy();
    return;
  }

  if (lower.startsWith('pet ')) {
    const target = lower.slice(4).trim();
    const validBuiltIns = ['cat', 'dog', 'bird'];
    const customIds = (appState.customPets || []).map((p) => p.id);
    if (!validBuiltIns.includes(target) && !customIds.includes(target)) {
      showBubble('Unknown Pet', `Try: cat, dog, bird${customIds.length ? ', ' + customIds.join(', ') : ''}.`, {
        durationMs: 4500,
      });
      return;
    }
    await applySettingsPatch({ petType: target });
    pet.triggerHappy();
    sfx.happy();
    showBubble('Switched Pet', `Say hello to ${target}!`, { durationMs: 3000 });
    return;
  }

  if (lower.startsWith('timer ')) {
    const parsed = parseDurationCommand(input.slice(6));
    if (!parsed) {
      showBubble('Invalid Timer', 'Try "timer 5m", "timer 1h30m study", or "timer 45s".', {
        durationMs: 4500,
      });
      return;
    }
    startTimer(parsed.seconds, parsed.label);
    return;
  }

  if (lower.startsWith('remind ') || lower.startsWith('add ')) {
    const eventText = input.replace(/^(remind|add)\s+/i, '').trim();
    const result = await bridge.addCalendarEvent(eventText);
    if (!result.ok) {
      showBubble('Calendar Error', result.error || 'Could not parse event.', { durationMs: 5000 });
      return;
    }
    appState.events.push(result.event);
    pet.triggerHappy();
    sfx.happy();
    const when = new Date(result.event.startISO).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    showBubble(
      'Event Saved',
      (container) => {
        const line = document.createElement('div');
        line.textContent = `${result.event.title} · ${when}`;
        container.appendChild(line);
        if (result.openWarning) {
          const warn = document.createElement('div');
          warn.className = 'bubble-time-sub';
          warn.textContent = result.openWarning;
          container.appendChild(warn);
        }
      },
      { durationMs: 6500 }
    );
    return;
  }

  // Fallback: check if user typed a bare duration like "5m" or natural event
  const bareDuration = parseDurationCommand(input);
  if (bareDuration && /^\d+\s*(h|m|s)/i.test(input)) {
    startTimer(bareDuration.seconds, bareDuration.label);
    return;
  }

  showBubble('Try a Command', 'Type "help" to see time, timer, add, agenda, and pet commands.', {
    durationMs: 4500,
  });
}

// ---------------------------------------------------------------------------
// Context Menu & Command Dock & Settings UI
// ---------------------------------------------------------------------------
function closeContextMenu() {
  els.contextMenu.hidden = true;
  els.customTimerForm.hidden = true;
  syncFocusable();
  syncMouseIgnore();
}

function openContextMenu(clientX, clientY) {
  closeSettings();
  const x = Math.max(8, Math.min(clientX, 300 - 222));
  const y = Math.max(8, Math.min(clientY, 350 - 275));
  els.contextMenu.style.left = `${x}px`;
  els.contextMenu.style.top = `${y}px`;
  els.contextMenu.hidden = false;
  syncPetMenuChips();
  syncMouseIgnore();
}

function openCommandBox(prefill = '') {
  closeContextMenu();
  els.commandToggle.hidden = true;
  els.commandForm.hidden = false;
  if (prefill) {
    els.commandInput.value = prefill;
  }
  syncFocusable();
  els.commandInput.focus();
  syncMouseIgnore();
}

function closeCommandBox() {
  els.commandForm.hidden = true;
  els.commandToggle.hidden = false;
  els.commandInput.value = '';
  syncFocusable();
  syncMouseIgnore();
}

function openSettings() {
  closeContextMenu();
  els.settingsPanel.hidden = false;
  syncFocusable();
  syncMouseIgnore();
}

function closeSettings() {
  els.settingsPanel.hidden = true;
  syncFocusable();
  syncMouseIgnore();
}

function syncPetMenuChips() {
  els.menuPetRow.replaceChildren();
  const pets = [
    { id: 'cat', label: 'Cat' },
    { id: 'dog', label: 'Dog' },
    { id: 'bird', label: 'Bird' },
    ...(appState.customPets || []).map((p) => ({ id: p.id, label: p.label })),
  ];

  for (const p of pets) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip-btn${appState.petType === p.id ? ' active' : ''}`;
    btn.textContent = p.label;
    btn.addEventListener('click', async () => {
      await applySettingsPatch({ petType: p.id });
      pet.triggerHappy();
      sfx.happy();
      closeContextMenu();
    });
    els.menuPetRow.appendChild(btn);
  }
}

function syncSettingsUI() {
  els.settingPet.replaceChildren();
  const pets = [
    { id: 'cat', label: 'Cat (Mochi)' },
    { id: 'dog', label: 'Dog (Biscuit)' },
    { id: 'bird', label: 'Bird (Pip)' },
    ...(appState.customPets || []).map((p) => ({ id: p.id, label: `${p.label} (Custom)` })),
  ];
  for (const p of pets) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    els.settingPet.appendChild(opt);
  }

  els.settingPet.value = appState.petType;
  els.settingScale.value = String(appState.scale);
  els.settingScaleVal.textContent = `${Number(appState.scale).toFixed(2).replace(/0$/, '')}x`;
  els.settingOnTop.checked = Boolean(appState.alwaysOnTop);
  els.settingLogin.checked = Boolean(appState.startAtLogin);
  els.settingSound.checked = Boolean(appState.soundEnabled);
  els.settingHourly.checked = Boolean(appState.hourlyChime);
}

async function applySettingsPatch(patch) {
  const updated = await bridge.updateSettings(patch);
  if (updated) {
    applyIncomingState(updated);
  }
}

function applyIncomingState(next) {
  const prevPet = appState.petType;
  appState = { ...appState, ...next };
  sfx.enabled = Boolean(appState.soundEnabled);
  pet.setScale(appState.scale);
  if (appState.petType !== prevPet) {
    pet.setPetType(appState.petType);
  }
  syncSettingsUI();
  syncPetMenuChips();
}

// Menu bindings
els.contextMenu.querySelectorAll('[data-timer]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const parsed = parseDurationCommand(btn.getAttribute('data-timer'));
    if (parsed) startTimer(parsed.seconds, parsed.label);
    closeContextMenu();
  });
});

els.customTimerToggle.addEventListener('click', () => {
  els.customTimerForm.hidden = !els.customTimerForm.hidden;
  syncFocusable();
  if (!els.customTimerForm.hidden) {
    els.customTimerInput.focus();
  }
});

els.customTimerForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const parsed = parseDurationCommand(els.customTimerInput.value);
  if (!parsed) {
    showBubble('Invalid Timer', 'Try "10m", "1h30m", or "45s tea".', { durationMs: 4000 });
    return;
  }
  startTimer(parsed.seconds, parsed.label);
  els.customTimerInput.value = '';
  closeContextMenu();
});

els.menuTime.addEventListener('click', () => {
  closeContextMenu();
  showTimeBubble();
});

els.menuAgenda.addEventListener('click', () => {
  closeContextMenu();
  showAgendaBubble();
});

els.menuAddEvent.addEventListener('click', () => {
  openCommandBox('add ');
});

els.menuCommand.addEventListener('click', () => {
  openCommandBox();
});

els.menuSettings.addEventListener('click', () => {
  openSettings();
});

// Command box bindings
els.commandToggle.addEventListener('click', () => openCommandBox());
els.commandForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const val = els.commandInput.value;
  closeCommandBox();
  await handleCommand(val);
});
els.commandInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeCommandBox();
});

// Settings panel bindings
els.settingsClose.addEventListener('click', () => closeSettings());
els.settingPet.addEventListener('change', () => applySettingsPatch({ petType: els.settingPet.value }));
els.settingScale.addEventListener('input', () => {
  const scale = Number(els.settingScale.value);
  els.settingScaleVal.textContent = `${scale.toFixed(2).replace(/0$/, '')}x`;
  pet.setScale(scale);
});
els.settingScale.addEventListener('change', () => {
  applySettingsPatch({ scale: Number(els.settingScale.value) });
});
els.settingOnTop.addEventListener('change', () => applySettingsPatch({ alwaysOnTop: els.settingOnTop.checked }));
els.settingLogin.addEventListener('change', () => applySettingsPatch({ startAtLogin: els.settingLogin.checked }));
els.settingSound.addEventListener('change', () => applySettingsPatch({ soundEnabled: els.settingSound.checked }));
els.settingHourly.addEventListener('change', () => applySettingsPatch({ hourlyChime: els.settingHourly.checked }));

// Global keyboard shortcuts inside window (and browser preview)
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
    e.preventDefault();
    openCommandBox();
  } else if (e.key === 'Escape') {
    closeContextMenu();
    closeSettings();
    if (!els.commandForm.hidden) closeCommandBox();
  }
});

// Dismiss context menu when clicking outside on canvas
window.addEventListener('pointerdown', (e) => {
  if (!els.contextMenu.hidden && !els.contextMenu.contains(e.target)) {
    closeContextMenu();
  }
  if (!els.settingsPanel.hidden && !els.settingsPanel.contains(e.target) && e.target !== els.menuSettings) {
    closeSettings();
  }
});

// ---------------------------------------------------------------------------
// Initialize 3D Pet Scene & Subscribe to Electron Main Events
// ---------------------------------------------------------------------------
const pet = new PetScene(els.canvas, {
  onPetClick: () => {
    sfx.happy();
  },
  onPetDoubleClick: () => {
    showTimeBubble();
  },
  onPetRightClick: (x, y) => {
    openContextMenu(x, y);
  },
  onHoverChange: (overPet) => {
    hoveringPet = overPet;
    syncMouseIgnore();
  },
  onDragStart: () => {
    closeContextMenu();
    bridge.startDrag();
  },
  onDragMove: (dx, dy) => {
    bridge.moveDrag(dx, dy);
  },
  onDragEnd: () => {
    bridge.endDrag();
  },
  onWalkStep: (dx) => {
    if (!hoveringPet && !hoveringUI && els.contextMenu.hidden && els.settingsPanel.hidden) {
      bridge.nudgeWindowX(dx);
    }
  },
  onStatusNote: (msg) => {
    showBubble('Model Notice', msg, { durationMs: 5000 });
  },
});

(async function bootstrap() {
  const initial = await bridge.getState();
  if (initial) {
    appState = { ...appState, ...initial };
    sfx.enabled = Boolean(appState.soundEnabled);
    pet.setScale(appState.scale);
    await pet.setPetType(appState.petType);
    syncSettingsUI();
    syncPetMenuChips();
  }

  bridge.onStateUpdate((next) => applyIncomingState(next));
  bridge.onFocusCommand(() => openCommandBox());
  bridge.onOpenSettings(() => openSettings());
  bridge.onVisibilityChange((visible) => pet.setPaused(!visible));
  bridge.onPetAlert((payload) => {
    pet.triggerAlert(5000);
    if (payload?.kind === 'chime') sfx.chime();
    else sfx.alert();
    showBubble(payload?.title || 'Reminder', payload?.body || 'Hey! Check your schedule.', {
      durationMs: 9000,
    });
  });

  // Web preview hourly chime & reminder loop when outside Electron
  if (bridge.isBrowserPreview) {
    let lastHour = -1;
    setInterval(() => {
      const now = new Date();
      if (appState.hourlyChime && now.getMinutes() === 0 && now.getHours() !== lastHour) {
        lastHour = now.getHours();
        pet.triggerAlert(4000);
        sfx.chime();
        showTimeBubble();
      }
    }, 15000);
  }
})();
