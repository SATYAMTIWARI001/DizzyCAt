/**
 * PixelPaw — Simplified Single-Screen Settings Logic & Live 3D Preview
 * Binds core settings controls (size, fur, quick outfits, roaming, offline voice, timers, quit)
 * plus the collapsed Advanced accordion to Electron IPC (`window.pixelpawPanel`)
 * or a BroadcastChannel/localStorage preview fallback when opened in a browser.
 */

import { PetViewport } from '../overlay/pet.js';
import { OUTFIT_CATALOG, SEASONAL_PRESETS } from '../overlay/outfits.js';
import { MicCapture } from '../renderer/voice/mic-capture.js';

const FUR_OPTIONS = [
  { id: 'orange_tabby', label: 'Orange Tabby', color: '#f4a259' },
  { id: 'black', label: 'Midnight Black', color: '#262832' },
  { id: 'white', label: 'Snow White', color: '#f4f1ea' },
  { id: 'grey', label: 'Silver Grey', color: '#8f97a5' },
  { id: 'calico', label: 'Calico', color: 'linear-gradient(135deg,#faf5ed 35%,#e77f3c 35%,#e77f3c 68%,#2d2727 68%)' },
];

const QUICK_OUTFIT_ITEMS = [
  { id: 'top_hat', slot: 'head', label: 'Top Hat', color: '#252730' },
  { id: 'wizard_hat', slot: 'head', label: 'Wizard Hat', color: '#4c3591' },
  { id: 'beanie', slot: 'head', label: 'Cozy Beanie', color: '#e63946' },
  { id: 'bow_tie', slot: 'neck', label: 'Bow Tie', color: '#e63946' },
  { id: 'glasses', slot: 'face', label: 'Glasses', color: '#2b2d42' },
  { id: 'scarf', slot: 'neck', label: 'Scarf', color: '#2a9d8f' },
];

const EYE_PRESETS = ['#38b000', '#f59e0b', '#38bdf8', '#2563eb', '#a855f7'];

function createPanelBridge() {
  if (window.pixelpawPanel) return { isElectron: true, api: window.pixelpawPanel };

  const LS_KEY = 'pixelpaw_preview_state_v1';
  let bc = null;
  try {
    bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('pixelpaw-preview') : null;
  } catch {}
  let memoryFallback = null;
  const listeners = new Map();
  const emit = (ev, d) => {
    for (const cb of listeners.get(ev) || []) cb(d);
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
      resetDefaults: async () => {
        memoryFallback = null;
        try {
          localStorage.removeItem(LS_KEY);
        } catch {}
        const def = loadLocal();
        saveLocal(def);
        emit('state', def);
        return def;
      },
      dispatchPetAction: (action) => {
        try {
          bc?.postMessage({ type: 'action', action });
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
      togglePauseTimer: async (id) => {
        const cur = loadLocal();
        const t = cur.timers.find((x) => x.id === id);
        if (t) {
          if (t.paused) {
            t.paused = false;
            t.endsAt = Date.now() + t.remainingMs;
          } else {
            t.paused = true;
            t.remainingMs = Math.max(0, t.endsAt - Date.now());
          }
          saveLocal(cur);
          emit('timers', cur.timers);
        }
        return t || null;
      },
      cancelTimer: async (id) => {
        const cur = loadLocal();
        cur.timers = cur.timers.filter((x) => x.id !== id);
        saveLocal(cur);
        emit('timers', cur.timers);
        return true;
      },
      addCalendarEvent: async (text) => {
        const cur = loadLocal();
        const ev = {
          id: `ev_${Date.now()}`,
          title: text.slice(0, 60),
          startISO: new Date(Date.now() + 3600_000).toISOString(),
          endISO: new Date(Date.now() + 7200_000).toISOString(),
        };
        cur.events.push(ev);
        saveLocal(cur);
        emit('events', cur.events);
        return { ok: true, event: ev };
      },
      updateCalendarEvent: async (id, patch) => {
        const cur = loadLocal();
        const ev = cur.events.find((x) => x.id === id);
        if (ev) {
          if (patch.title) ev.title = patch.title;
          if (patch.startISO) ev.startISO = patch.startISO;
          saveLocal(cur);
          emit('events', cur.events);
        }
        return { ok: Boolean(ev) };
      },
      deleteCalendarEvent: async (id) => {
        const cur = loadLocal();
        cur.events = cur.events.filter((x) => x.id !== id);
        saveLocal(cur);
        emit('events', cur.events);
        return { ok: true };
      },
      reexportCalendarEvent: async () => ({ ok: true }),
      getVoiceStatus: async () => ({
        enabled: false,
        mode: 'wake',
        muted: false,
        modelId: 'en-us',
        modelInstalled: false,
        models: [],
        phase: 'idle',
        cheatSheet: [],
        platform: 'web',
      }),
      runVoiceCommand: async () => ({ ok: false, speech: 'Voice commands require the PixelPaw desktop app (`npm start`).' }),
      confirmVoiceAction: async () => ({ ok: false }),
      toggleMuteMic: async () => false,
      checkMicPermission: async () => ({ status: 'granted', granted: true }),
      openPermissionSettings: async () => ({ ok: false }),
      downloadVoiceModel: async () => ({ ok: false, error: 'Model download runs inside the PixelPaw desktop app (`npm start`).' }),
      listTTSVoices: async () => [],
      testTTS: async () => ({ ok: false }),
      stopTTS: async () => true,
      refreshApps: async () => [],
      undoHistoryEntry: async () => ({ ok: false }),
      clearHistory: async () => true,
      onStateChanged: (cb) => on('state', cb),
      onTimersUpdated: (cb) => on('timers', cb),
      onEventsUpdated: (cb) => on('events', cb),
      onNavigate: (cb) => on('nav', cb),
      onVoiceLevel: (cb) => on('voiceLevel', cb),
      onVoiceTranscript: (cb) => on('voiceTranscript', cb),
      onVoicePartial: (cb) => on('voicePartial', cb),
      onVoiceStatus: (cb) => on('voiceStatus', cb),
      onVoiceDownloadProgress: (cb) => on('voiceDl', cb),
      onVoiceConfirmPending: (cb) => on('voiceConfirm', cb),
    },
  };
}

function parseDurationSeconds(input) {
  const str = String(input || '').trim().toLowerCase();
  if (!str) return null;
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
  const plain = str.match(/^(\d+)$/);
  return plain ? Math.max(1, Number(plain[1]) * 60) : null;
}

function formatRemaining(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function initPanel() {
  const { api } = createPanelBridge();
  let state = await api.getState();
  let voiceStatus = state.voiceStatus || (await api.getVoiceStatus());

  // Live 3D Preview Viewport
  const previewCanvas = document.getElementById('preview-canvas');
  const preview = new PetViewport(previewCanvas, { mode: 'preview', assetsBase: '../assets' });
  let previewYaw = 0.42;
  let previewDragging = false;
  let previewLastX = 0;

  previewCanvas.addEventListener('mousedown', (e) => {
    previewDragging = true;
    previewLastX = e.clientX;
  });
  window.addEventListener('mousemove', (e) => {
    if (!previewDragging) return;
    const dx = e.clientX - previewLastX;
    previewLastX = e.clientX;
    previewYaw += dx * 0.015;
    preview.setYaw(previewYaw);
  });
  window.addEventListener('mouseup', () => {
    previewDragging = false;
  });

  preview.onFrame = (dt) => {
    if (!previewDragging) {
      previewYaw += dt * 0.18;
      preview.setYaw(previewYaw);
    }
  };
  preview.start();
  window.addEventListener('resize', () => preview.resize());

  // Preview Animation Buttons
  document.querySelectorAll('.preview-actions button[data-anim]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const anim = btn.dataset.anim;
      preview.animController?.play(anim, {
        once: anim === 'happy' || anim === 'meow' || anim === 'jump',
        onFinished: () => preview.animController?.play('idle'),
      });
      if (anim === 'happy') preview.spawnHearts(4);
      api.dispatchPetAction({ type: 'play-anim', name: anim });
    });
  });

  // Topbar Show/Hide + Quit App
  const btnTogglePet = document.getElementById('btn-toggle-pet');
  btnTogglePet.addEventListener('click', () => api.updateState({ petEnabled: !state.petEnabled }));
  document.getElementById('btn-quit-app').addEventListener('click', () => api.quitApp?.());

  // Open Advanced accordion cleanly when requested via IPC
  const advancedDetails = document.getElementById('advanced-details');
  api.onNavigate((sec) => {
    if (sec && sec !== 'home' && sec !== 'timers' && sec !== 'outfits' && sec !== 'pet') {
      advancedDetails.open = true;
    }
  });

  // Pet Size Slider
  const sizeSlider = document.getElementById('size-slider');
  const sizeValue = document.getElementById('size-value');
  sizeSlider.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    sizeValue.textContent = `${val}%`;
    preview.setSizePercent(val);
    api.updateState({ sizes: { [state.petType || 'cat']: val } });
  });
  document.getElementById('btn-reset-size').addEventListener('click', () => {
    api.updateState({ sizes: { [state.petType || 'cat']: 100 } });
  });

  // Fur Color Swatches
  function buildFurChoices() {
    const container = document.getElementById('fur-choices');
    container.innerHTML = '';
    for (const f of FUR_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `swatch-btn${state.furPattern === f.id ? ' selected' : ''}`;
      const dot = document.createElement('span');
      dot.className = 'swatch-dot';
      dot.style.background = f.color;
      const lbl = document.createElement('span');
      lbl.textContent = f.label;
      btn.append(dot, lbl);
      btn.addEventListener('click', () => api.updateState({ furPattern: f.id }));
      container.appendChild(btn);
    }
  }

  // Quick Outfits Grid (Hat, Bow Tie, Glasses, Scarf)
  function buildQuickOutfits() {
    const grid = document.getElementById('quick-outfits-grid');
    grid.innerHTML = '';
    for (const item of QUICK_OUTFIT_ITEMS) {
      const equipped = state.outfits?.[item.slot];
      const isEquipped = equipped?.id === item.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn-secondary${isEquipped ? ' selected' : ''}`;
      btn.textContent = isEquipped ? `${item.label} ✓` : item.label;
      btn.addEventListener('click', () => {
        api.updateState({
          outfits: {
            [item.slot]: isEquipped ? null : { id: item.id, color: item.color },
          },
        });
      });
      grid.appendChild(btn);
    }
  }

  document.getElementById('btn-clear-outfits').addEventListener('click', () => {
    api.updateState({ outfits: { head: null, face: null, neck: null, back: null } });
  });

  // Advanced: Pet Choices, Eye Colors, Seasonal Looks & Full Outfits
  function buildPetChoices() {
    const container = document.getElementById('pet-choices');
    container.innerHTML = '';
    const pets = state.petsConfig?.pets || [
      { id: 'cat', label: 'Cat' },
      { id: 'dog', label: 'Dog' },
      { id: 'bird', label: 'Bird' },
    ];
    for (const p of pets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn-secondary${state.petType === p.id ? ' selected' : ''}`;
      btn.textContent = p.label.split(' ')[0];
      btn.addEventListener('click', () => api.updateState({ petType: p.id }));
      container.appendChild(btn);
    }
  }

  const eyeColorInput = document.getElementById('eye-color-input');
  function buildEyePresets() {
    const container = document.getElementById('eye-presets');
    container.innerHTML = '';
    for (const hex of EYE_PRESETS) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `eye-dot${(state.eyeColor || '').toLowerCase() === hex ? ' selected' : ''}`;
      dot.style.background = hex;
      dot.title = hex;
      dot.addEventListener('click', () => api.updateState({ eyeColor: hex }));
      container.appendChild(dot);
    }
    eyeColorInput.value = state.eyeColor || '#38b000';
  }
  eyeColorInput.addEventListener('input', (e) => api.updateState({ eyeColor: e.target.value }));

  const seasonalContainer = document.getElementById('seasonal-presets');
  for (const [, preset] of Object.entries(SEASONAL_PRESETS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-secondary';
    btn.textContent = preset.label;
    btn.addEventListener('click', () => api.updateState({ outfits: preset.outfits }));
    seasonalContainer.appendChild(btn);
  }

  document.getElementById('btn-random-outfit').addEventListener('click', () => {
    const pickSlot = (slot) => {
      const pool = OUTFIT_CATALOG.filter((o) => o.slot === slot);
      if (!pool.length || Math.random() < 0.25) return null;
      const item = pool[Math.floor(Math.random() * pool.length)];
      return { id: item.id, color: item.defaultColor };
    };
    api.updateState({
      outfits: {
        head: pickSlot('head'),
        face: Math.random() < 0.45 ? pickSlot('face') : null,
        neck: pickSlot('neck'),
        back: Math.random() < 0.45 ? pickSlot('back') : null,
      },
    });
  });

  function buildOutfitSlots() {
    const container = document.getElementById('outfit-slots-container');
    container.innerHTML = '';
    const slotTitles = {
      head: 'Head',
      face: 'Face',
      neck: 'Neck',
      back: 'Back',
    };
    for (const slot of ['head', 'face', 'neck', 'back']) {
      const heading = document.createElement('div');
      heading.className = 'slot-label';
      heading.textContent = slotTitles[slot];
      container.appendChild(heading);

      const list = document.createElement('div');
      list.className = 'outfit-list';
      const equipped = state.outfits?.[slot];

      for (const item of OUTFIT_CATALOG.filter((o) => o.slot === slot)) {
        const isEquipped = equipped?.id === item.id;
        const row = document.createElement('div');
        row.className = `outfit-row${isEquipped ? ' equipped' : ''}`;

        const name = document.createElement('span');
        name.className = 'outfit-row-name';
        name.textContent = item.label;

        const colorPicker = document.createElement('input');
        colorPicker.type = 'color';
        colorPicker.value = isEquipped ? equipped.color : item.defaultColor;
        colorPicker.title = `Color for ${item.label}`;
        colorPicker.addEventListener('input', (e) => {
          api.updateState({ outfits: { [slot]: { id: item.id, color: e.target.value } } });
        });

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = isEquipped ? 'btn-primary' : 'btn-secondary';
        toggleBtn.textContent = isEquipped ? 'Remove' : 'Equip';
        toggleBtn.addEventListener('click', () => {
          api.updateState({
            outfits: {
              [slot]: isEquipped ? null : { id: item.id, color: colorPicker.value },
            },
          });
        });

        row.append(name, colorPicker, toggleBtn);
        list.appendChild(row);
      }

      container.appendChild(list);
    }
  }

  // Behavior Controls
  const behRoaming = document.getElementById('beh-roaming');
  const behStay = document.getElementById('beh-stay');
  const behArea = document.getElementById('beh-roam-area');
  const behActivity = document.getElementById('beh-activity');
  const behSleepMin = document.getElementById('beh-sleep-min');
  const behSounds = document.getElementById('beh-sounds');
  const behPersonality = document.getElementById('beh-personality');
  const behFps = document.getElementById('beh-fps');

  behRoaming.addEventListener('change', () => api.updateState({ behavior: { roaming: behRoaming.checked } }));
  behStay.addEventListener('change', () => api.updateState({ behavior: { stayInOneSpot: behStay.checked } }));
  behArea.addEventListener('change', () => api.updateState({ behavior: { roamArea: behArea.value } }));
  behActivity.addEventListener('change', () => api.updateState({ behavior: { activityLevel: behActivity.value } }));
  behSleepMin.addEventListener('change', () =>
    api.updateState({ behavior: { sleepMinutes: Number(behSleepMin.value) || 2 } })
  );
  behSounds.addEventListener('change', () => api.updateState({ behavior: { sounds: behSounds.checked } }));
  behPersonality.addEventListener('change', () =>
    api.updateState({ behavior: { personalityLines: behPersonality.checked } })
  );
  behFps.addEventListener('change', () => api.updateState({ behavior: { fpsCap: Number(behFps.value) } }));

  // Timers
  document.querySelectorAll('.quick-timer').forEach((btn) => {
    btn.addEventListener('click', () => {
      api.addTimer(Number(btn.dataset.sec), btn.dataset.label);
    });
  });

  document.getElementById('custom-timer-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const durEl = document.getElementById('timer-dur-input');
    const lblEl = document.getElementById('timer-label-input');
    const secs = parseDurationSeconds(durEl.value);
    if (!secs) {
      durEl.focus();
      return;
    }
    await api.addTimer(secs, lblEl.value.trim() || 'Timer');
    durEl.value = '';
    lblEl.value = '';
  });

  function renderTimers() {
    const timers = state.timers || [];
    const now = Date.now();
    const listEl = document.getElementById('timers-list');

    listEl.innerHTML = '';
    if (!timers.length) return;

    for (const t of timers) {
      const rem = t.paused ? t.remainingMs : Math.max(0, t.endsAt - now);
      const card = document.createElement('div');
      card.className = 'list-card';

      const main = document.createElement('div');
      main.className = 'list-main';
      const title = document.createElement('div');
      title.className = 'list-title';
      title.textContent = t.label;
      const sub = document.createElement('div');
      sub.className = 'list-sub';
      sub.textContent = `${formatRemaining(rem)}${t.paused ? ' (Paused)' : ''}`;
      main.append(title, sub);

      const actions = document.createElement('div');
      actions.className = 'list-actions';

      const pauseBtn = document.createElement('button');
      pauseBtn.type = 'button';
      pauseBtn.textContent = t.paused ? 'Resume' : 'Pause';
      pauseBtn.addEventListener('click', () => api.togglePauseTimer(t.id));

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => api.cancelTimer(t.id));

      actions.append(pauseBtn, cancelBtn);
      card.append(main, actions);
      listEl.appendChild(card);
    }
  }
  setInterval(renderTimers, 1000);

  // Calendar (Advanced)
  const time24h = document.getElementById('time-24h');
  const timeChime = document.getElementById('time-chime');
  time24h.addEventListener('change', () => api.updateState({ time: { format24h: time24h.checked } }));
  timeChime.addEventListener('change', () => api.updateState({ time: { hourlyChime: timeChime.checked } }));

  const calFeedback = document.getElementById('calendar-feedback');
  document.getElementById('calendar-add-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('calendar-text-input');
    const text = input.value.trim();
    if (!text) return;
    const res = await api.addCalendarEvent(text);
    if (res?.ok) {
      input.value = '';
      calFeedback.textContent = res.icsOpened
        ? `Added "${res.event.title}" and opened .ics in your calendar app.`
        : `Saved "${res.event.title}" locally.`;
    } else {
      calFeedback.textContent = res?.error || 'Could not parse event date/time.';
    }
  });

  function renderEvents() {
    const events = state.events || [];
    const listEl = document.getElementById('events-list');
    listEl.innerHTML = '';

    if (!events.length) {
      const empty = document.createElement('p');
      empty.className = 'muted-note flush';
      empty.textContent = 'No saved events yet.';
      listEl.appendChild(empty);
      return;
    }

    for (const ev of events) {
      const card = document.createElement('div');
      card.className = 'list-card';

      const main = document.createElement('div');
      main.className = 'list-main';
      const title = document.createElement('div');
      title.className = 'list-title';
      title.textContent = ev.title;
      const sub = document.createElement('div');
      sub.className = 'list-sub';
      sub.textContent = new Date(ev.startISO).toLocaleString([], {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: !(state.time?.format24h),
      });
      main.append(title, sub);

      const actions = document.createElement('div');
      actions.className = 'list-actions';

      const icsBtn = document.createElement('button');
      icsBtn.type = 'button';
      icsBtn.textContent = '.ics';
      icsBtn.addEventListener('click', () => api.reexportCalendarEvent(ev.id));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', () => api.deleteCalendarEvent(ev.id));

      actions.append(icsBtn, delBtn);
      card.append(main, actions);
      listEl.appendChild(card);
    }
  }

  // System Settings (Advanced)
  const setTop = document.getElementById('set-top');
  const setLogin = document.getElementById('set-login');
  const setPaused = document.getElementById('set-paused');
  const setMulti = document.getElementById('set-multimonitor');
  const setTheme = document.getElementById('set-theme');
  const setShortcut = document.getElementById('set-shortcut');

  setTop.addEventListener('change', () => api.updateState({ settings: { alwaysOnTop: setTop.checked } }));
  setLogin.addEventListener('change', () => api.updateState({ settings: { startAtLogin: setLogin.checked } }));
  setPaused.addEventListener('change', () => api.updateState({ paused: setPaused.checked }));
  setMulti.addEventListener('change', () => api.updateState({ settings: { multiMonitor: setMulti.value } }));
  setTheme.addEventListener('change', () => api.updateState({ settings: { theme: setTheme.value } }));
  setShortcut.addEventListener('change', () => {
    const val = setShortcut.value.trim();
    if (val) api.updateState({ settings: { shortcut: val } });
  });
  document.getElementById('btn-reset-all').addEventListener('click', () => api.resetDefaults());

  // Voice & Offline Speech Controls
  const confirmBanner = document.getElementById('voice-confirm-banner');
  const confirmBannerText = document.getElementById('voice-confirm-banner-text');
  document.getElementById('voice-confirm-yes').addEventListener('click', () => api.confirmVoiceAction(true));
  document.getElementById('voice-confirm-no').addEventListener('click', () => api.confirmVoiceAction(false));

  const voiceEnabled = document.getElementById('voice-enabled');
  const voiceModelStatus = document.getElementById('voice-model-status');
  const btnVoiceMute = document.getElementById('btn-voice-mute');
  const btnDownloadModel = document.getElementById('btn-download-model');
  const voiceDlWrap = document.getElementById('voice-dl-wrap');
  const voiceDlBar = document.getElementById('voice-dl-bar');
  const voiceDlLabel = document.getElementById('voice-dl-label');

  const voicePhasePill = document.getElementById('voice-phase-pill');
  const voiceStatusDesc = document.getElementById('voice-status-desc');
  const voiceMode = document.getElementById('voice-mode');
  const voiceAlwaysWarn = document.getElementById('voice-always-warn');
  const voiceWakePhrase = document.getElementById('voice-wake-phrase');
  const voicePttShortcut = document.getElementById('voice-ptt-shortcut');
  const voicePanicShortcut = document.getElementById('voice-panic-shortcut');
  const voiceModelId = document.getElementById('voice-model-id');
  const voiceMicDevice = document.getElementById('voice-mic-device');
  const voiceLevelBar = document.getElementById('voice-level-bar');
  const btnTestMic = document.getElementById('btn-test-mic');
  const voiceLiveTranscript = document.getElementById('voice-live-transcript');
  const btnRefreshApps = document.getElementById('btn-refresh-apps');
  const voiceTtsVoice = document.getElementById('voice-tts-voice');
  const voiceTtsRate = document.getElementById('voice-tts-rate');
  const voiceTtsRateVal = document.getElementById('voice-tts-rate-val');
  const voiceTtsVolume = document.getElementById('voice-tts-volume');
  const voiceTtsVolVal = document.getElementById('voice-tts-vol-val');
  const voiceSpeakResponses = document.getElementById('voice-speak-responses');
  const voiceBubblesOnly = document.getElementById('voice-bubbles-only');
  const voiceConfidence = document.getElementById('voice-confidence');
  const voiceConfVal = document.getElementById('voice-conf-val');
  const voiceConfirmLevel = document.getElementById('voice-confirm-level');
  const voiceWhisperFlag = document.getElementById('voice-whisper-flag');

  if (state.platform !== 'darwin') {
    document.querySelectorAll('.mac-only').forEach((el) => el.classList.add('hidden'));
  }

  voiceEnabled.addEventListener('change', () => api.updateState({ voice: { enabled: voiceEnabled.checked } }));
  voiceMode.addEventListener('change', () => api.updateState({ voice: { mode: voiceMode.value } }));
  voiceWakePhrase.addEventListener('change', () => {
    const val = voiceWakePhrase.value.trim();
    if (val) api.updateState({ voice: { wakePhrase: val } });
  });
  voicePttShortcut.addEventListener('change', () => {
    const val = voicePttShortcut.value.trim();
    if (val) api.updateState({ voice: { pttShortcut: val } });
  });
  voicePanicShortcut.addEventListener('change', () => {
    const val = voicePanicShortcut.value.trim();
    if (val) api.updateState({ voice: { panicShortcut: val } });
  });
  voiceModelId.addEventListener('change', () => api.updateState({ voice: { modelId: voiceModelId.value } }));
  voiceWhisperFlag.addEventListener('change', () =>
    api.updateState({ voice: { whisperDictation: voiceWhisperFlag.checked } })
  );
  voiceMicDevice.addEventListener('change', () => api.updateState({ voice: { micDeviceId: voiceMicDevice.value } }));
  voiceTtsVoice.addEventListener('change', () => api.updateState({ voice: { ttsVoice: voiceTtsVoice.value } }));
  voiceTtsRate.addEventListener('input', () => {
    voiceTtsRateVal.textContent = `${Number(voiceTtsRate.value).toFixed(1)}x`;
  });
  voiceTtsRate.addEventListener('change', () => api.updateState({ voice: { ttsRate: Number(voiceTtsRate.value) } }));
  voiceTtsVolume.addEventListener('input', () => {
    voiceTtsVolVal.textContent = `${voiceTtsVolume.value}%`;
  });
  voiceTtsVolume.addEventListener('change', () =>
    api.updateState({ voice: { ttsVolume: Number(voiceTtsVolume.value) } })
  );
  voiceSpeakResponses.addEventListener('change', () =>
    api.updateState({ voice: { speakResponses: voiceSpeakResponses.checked } })
  );
  voiceBubblesOnly.addEventListener('change', () =>
    api.updateState({ voice: { bubblesOnly: voiceBubblesOnly.checked } })
  );
  voiceConfidence.addEventListener('input', () => {
    voiceConfVal.textContent = Number(voiceConfidence.value).toFixed(2);
  });
  voiceConfidence.addEventListener('change', () =>
    api.updateState({ voice: { confidenceThreshold: Number(voiceConfidence.value) } })
  );
  voiceConfirmLevel.addEventListener('change', () =>
    api.updateState({ voice: { confirmationLevel: voiceConfirmLevel.value } })
  );

  btnVoiceMute.addEventListener('click', () => api.toggleMuteMic());
  btnRefreshApps.addEventListener('click', async () => {
    btnRefreshApps.disabled = true;
    await api.refreshApps();
    voiceStatus = await api.getVoiceStatus();
    renderVoiceSection();
    btnRefreshApps.disabled = false;
  });

  btnDownloadModel.addEventListener('click', async () => {
    btnDownloadModel.disabled = true;
    voiceDlWrap.classList.remove('hidden');
    voiceDlBar.style.width = '5%';
    voiceDlLabel.textContent = 'Downloading offline speech model (~40 MB)...';
    const res = await api.downloadVoiceModel(voiceModelId.value || 'en-us');
    btnDownloadModel.disabled = false;
    voiceStatus = await api.getVoiceStatus();
    renderVoiceSection();
    if (res?.ok) {
      voiceDlLabel.textContent = 'Offline speech model ready!';
    } else if (res?.error) {
      voiceDlLabel.textContent = res.error;
    }
  });

  document.getElementById('btn-check-mic-perm').addEventListener('click', async () => {
    const res = await api.checkMicPermission();
    voiceStatusDesc.textContent = res.granted
      ? 'Microphone permission granted.'
      : `Microphone permission status: ${res.status || 'denied'}. Open Mic Settings to allow.`;
  });
  document.querySelectorAll('.perm-link').forEach((btn) => {
    btn.addEventListener('click', () => api.openPermissionSettings(btn.dataset.perm));
  });
  document.getElementById('btn-test-tts').addEventListener('click', () =>
    api.testTTS('Meow! Hello, I am PixelPaw.')
  );
  document.getElementById('btn-stop-tts').addEventListener('click', () => api.stopTTS());

  async function populateMicDevices() {
    try {
      const list = await MicCapture.listMicrophones();
      const selected = state.voice?.micDeviceId || 'default';
      voiceMicDevice.innerHTML = '';
      const defOpt = document.createElement('option');
      defOpt.value = 'default';
      defOpt.textContent = 'System Default';
      voiceMicDevice.appendChild(defOpt);
      for (const dev of list) {
        const opt = document.createElement('option');
        opt.value = dev.deviceId;
        opt.textContent = dev.label;
        voiceMicDevice.appendChild(opt);
      }
      voiceMicDevice.value = selected;
    } catch {}
  }

  let micTester = null;
  let micTestStopTimer = null;
  async function stopMicTest() {
    if (micTestStopTimer) {
      clearTimeout(micTestStopTimer);
      micTestStopTimer = null;
    }
    if (micTester) {
      await micTester.stop();
      micTester = null;
    }
    btnTestMic.textContent = 'Test Mic';
    voiceLevelBar.style.width = '0%';
  }

  btnTestMic.addEventListener('click', async () => {
    if (micTester) {
      await stopMicTest();
      return;
    }
    micTester = new MicCapture({
      workletUrl: '../renderer/voice/audio-worklet.js',
      onLevel: (rms) => {
        const pct = Math.min(100, Math.round(rms * 450));
        voiceLevelBar.style.width = `${pct}%`;
      },
    });
    try {
      btnTestMic.textContent = 'Stop Test';
      await micTester.start(voiceMicDevice.value);
      await populateMicDevices();
      micTestStopTimer = setTimeout(stopMicTest, 10_000);
    } catch (err) {
      voiceStatusDesc.textContent = `Mic test failed: ${err.message}`;
      await stopMicTest();
    }
  });

  async function loadTTSVoicesList() {
    const ttsVoices = (await api.listTTSVoices()) || [];
    const cur = state.voice?.ttsVoice || '';
    voiceTtsVoice.innerHTML = '';
    const def = document.createElement('option');
    def.value = '';
    def.textContent = 'System Default';
    voiceTtsVoice.appendChild(def);
    for (const vName of ttsVoices) {
      const opt = document.createElement('option');
      opt.value = vName;
      opt.textContent = vName;
      voiceTtsVoice.appendChild(opt);
    }
    voiceTtsVoice.value = cur;
  }

  function renderVoiceSection() {
    const v = state.voice || {};
    voiceEnabled.checked = Boolean(v.enabled);
    voiceMode.value = v.mode || 'wake';
    voiceAlwaysWarn.classList.toggle('hidden', v.mode !== 'always');
    voiceWakePhrase.value = v.wakePhrase || 'hey pixel';
    voicePttShortcut.value = v.pttShortcut || 'CommandOrControl+Shift+Space';
    voicePanicShortcut.value = v.panicShortcut || 'CommandOrControl+Shift+M';
    voiceModelId.value = v.modelId || 'en-us';
    voiceWhisperFlag.checked = Boolean(v.whisperDictation);
    voiceTtsRate.value = String(v.ttsRate ?? 1.0);
    voiceTtsRateVal.textContent = `${Number(v.ttsRate ?? 1.0).toFixed(1)}x`;
    voiceTtsVolume.value = String(v.ttsVolume ?? 85);
    voiceTtsVolVal.textContent = `${v.ttsVolume ?? 85}%`;
    voiceSpeakResponses.checked = v.speakResponses !== false;
    voiceBubblesOnly.checked = Boolean(v.bubblesOnly);
    voiceConfidence.value = String(v.confidenceThreshold ?? 0.52);
    voiceConfVal.textContent = Number(v.confidenceThreshold ?? 0.52).toFixed(2);
    voiceConfirmLevel.value = v.confirmationLevel || 'high';

    const st = state.voiceStatus || voiceStatus || {};
    const selectedModel = (st.models || []).find((m) => m.id === (v.modelId || 'en-us'));
    const installed = selectedModel ? selectedModel.installed : Boolean(st.modelInstalled);

    if (!installed) {
      voiceModelStatus.textContent = 'Offline speech model not downloaded yet.';
      btnDownloadModel.textContent = 'Download voice model';
      btnDownloadModel.classList.remove('hidden');
      btnVoiceMute.classList.add('hidden');
      voiceStatusDesc.textContent = 'Optional 100% offline Vosk speech recognition (~40 MB one-time download).';
    } else if (!v.enabled || v.mode === 'off') {
      voiceModelStatus.textContent = `Offline model ready (${st.appCount ?? 0} apps indexed).`;
      btnDownloadModel.classList.add('hidden');
      btnVoiceMute.classList.add('hidden');
      voiceStatusDesc.textContent = 'Toggle Voice Assistant above whenever you want hands-free control.';
    } else {
      voiceModelStatus.textContent = v.muted
        ? 'Microphone muted'
        : `Listening (${v.mode === 'wake' ? `say "${v.wakePhrase || 'hey pixel'}"` : v.mode})`;
      btnDownloadModel.classList.add('hidden');
      btnVoiceMute.classList.remove('hidden');
      btnVoiceMute.textContent = v.muted ? 'Unmute' : 'Mute';
      btnVoiceMute.classList.toggle('active', Boolean(v.muted));
      voiceStatusDesc.textContent = st.workerStatus?.message || `Offline voice active • ${st.appCount ?? 0} apps ready`;
    }

    voicePhasePill.textContent = v.muted ? 'muted' : st.phase || 'idle';

    if (st.pendingConfirm?.prompt) {
      confirmBannerText.textContent = st.pendingConfirm.prompt;
      confirmBanner.classList.remove('hidden');
    } else {
      confirmBanner.classList.add('hidden');
    }
  }

  // Commands, Macros, Bookmarks & History (Advanced)
  const panelCmdResult = document.getElementById('panel-cmd-result');
  document.getElementById('panel-cmd-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('panel-cmd-input');
    const txt = input.value.trim();
    if (!txt) return;
    const res = await api.runVoiceCommand(txt);
    panelCmdResult.textContent = res?.speech || res?.prompt || (res?.ok ? 'Done!' : 'Could not run command.');
    if (res?.ok) input.value = '';
  });

  document.getElementById('macro-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const trigEl = document.getElementById('macro-trigger');
    const stepsEl = document.getElementById('macro-steps');
    const trigger = trigEl.value.trim();
    const steps = stepsEl.value
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!trigger || !steps.length) return;
    const cur = [...(state.voice?.macros || [])];
    cur.push({ id: `macro_${Date.now()}`, trigger, steps });
    await api.updateState({ voice: { macros: cur } });
    trigEl.value = '';
    stepsEl.value = '';
  });

  document.getElementById('bookmark-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameEl = document.getElementById('bookmark-name');
    const urlEl = document.getElementById('bookmark-url');
    const key = nameEl.value.trim().toLowerCase();
    const url = urlEl.value.trim();
    if (!key || !url) return;
    const next = { ...(state.voice?.bookmarks || {}), [key]: url };
    await api.updateState({ voice: { bookmarks: next } });
    nameEl.value = '';
    urlEl.value = '';
  });

  const cheatSearch = document.getElementById('cheat-search');
  cheatSearch.addEventListener('input', () => renderCheatSheet());
  document.getElementById('btn-clear-history').addEventListener('click', () => api.clearHistory());

  function renderMacros() {
    const listEl = document.getElementById('macros-list');
    listEl.innerHTML = '';
    const macros = state.voice?.macros || [];
    for (const m of macros) {
      const card = document.createElement('div');
      card.className = 'list-card';
      const main = document.createElement('div');
      main.className = 'list-main';
      const title = document.createElement('div');
      title.className = 'list-title';
      title.textContent = `"${m.trigger}"`;
      const sub = document.createElement('div');
      sub.className = 'list-sub';
      sub.textContent = (m.steps || []).join(' → ');
      main.append(title, sub);

      const actions = document.createElement('div');
      actions.className = 'list-actions';
      const runBtn = document.createElement('button');
      runBtn.type = 'button';
      runBtn.textContent = 'Run';
      runBtn.addEventListener('click', () => api.runVoiceCommand(m.trigger));
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        const filtered = macros.filter((x) => x.id !== m.id);
        await api.updateState({ voice: { macros: filtered } });
      });
      actions.append(runBtn, delBtn);
      card.append(main, actions);
      listEl.appendChild(card);
    }
  }

  function renderBookmarks() {
    const listEl = document.getElementById('bookmarks-list');
    listEl.innerHTML = '';
    const bm = state.voice?.bookmarks || {};
    for (const [key, url] of Object.entries(bm)) {
      const card = document.createElement('div');
      card.className = 'list-card';
      const main = document.createElement('div');
      main.className = 'list-main';
      const title = document.createElement('div');
      title.className = 'list-title';
      title.textContent = `open ${key}`;
      const sub = document.createElement('div');
      sub.className = 'list-sub';
      sub.textContent = url;
      main.append(title, sub);

      const actions = document.createElement('div');
      actions.className = 'list-actions';
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        const copy = { ...bm };
        delete copy[key];
        await api.updateState({ voice: { bookmarks: copy } });
      });
      actions.appendChild(delBtn);
      card.append(main, actions);
      listEl.appendChild(card);
    }
  }

  function renderCheatSheet() {
    const listEl = document.getElementById('cheat-list');
    listEl.innerHTML = '';
    const sheet = state.voiceStatus?.cheatSheet || voiceStatus?.cheatSheet || [];
    const q = cheatSearch.value.trim().toLowerCase();
    const filtered = sheet.filter(
      (item) =>
        !q ||
        item.category.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.examples || []).some((ex) => ex.toLowerCase().includes(q))
    );
    for (const item of filtered) {
      const card = document.createElement('div');
      card.className = 'list-card';
      const main = document.createElement('div');
      main.className = 'list-main';
      const title = document.createElement('div');
      title.className = 'list-title';
      title.textContent = `${item.category}: ${item.description}`;
      const sub = document.createElement('div');
      sub.className = 'list-sub';
      sub.textContent = `Try: ${(item.examples || []).map((ex) => `"${ex}"`).join('  •  ')}`;
      main.append(title, sub);

      const badge = document.createElement('span');
      badge.className = `badge ${item.dangerLevel === 'HIGH' ? 'high' : item.dangerLevel === 'MEDIUM' ? 'medium' : ''}`;
      badge.textContent = item.dangerLevel;
      card.append(main, badge);
      listEl.appendChild(card);
    }
  }

  function renderHistorySection() {
    const listEl = document.getElementById('history-list');
    listEl.innerHTML = '';
    const entries = state.voiceHistory || [];
    if (!entries.length) {
      const p = document.createElement('p');
      p.className = 'muted-note flush';
      p.textContent = 'No commands run yet.';
      listEl.appendChild(p);
      return;
    }
    for (const item of entries.slice(0, 40)) {
      const card = document.createElement('div');
      card.className = 'list-card';
      const main = document.createElement('div');
      main.className = 'list-main';
      const title = document.createElement('div');
      title.className = 'list-title';
      title.textContent = item.heardText ? `"${item.heardText}"` : item.summary;
      const sub = document.createElement('div');
      sub.className = 'list-sub';
      const when = new Date(item.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      sub.textContent = `${when} • ${item.result}${item.undone ? ' (Undone)' : ''}`;
      main.append(title, sub);

      const actions = document.createElement('div');
      actions.className = 'list-actions';
      if (item.undoAction && !item.undone) {
        const undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.textContent = 'Undo';
        undoBtn.addEventListener('click', () => api.undoHistoryEntry(item.id));
        actions.appendChild(undoBtn);
      }
      card.append(main, actions);
      listEl.appendChild(card);
    }
  }

  // Sync UI from State Snapshot
  async function syncUI(nextState) {
    if (!nextState) return;
    state = nextState;

    document.documentElement.dataset.theme = state.settings?.theme || 'system';
    btnTogglePet.textContent = state.petEnabled ? 'Hide Pet' : 'Show Pet';
    btnTogglePet.classList.toggle('active', Boolean(state.petEnabled));

    const petSize = state.sizes?.[state.petType] ?? 100;
    sizeSlider.value = String(petSize);
    sizeValue.textContent = `${petSize}%`;

    await preview.setPet(state.petType || 'cat', {
      furPattern: state.furPattern || 'orange_tabby',
      eyeColor: state.eyeColor || '#38b000',
      sizePercent: petSize,
      outfits: state.outfits || {},
    });

    buildFurChoices();
    buildQuickOutfits();
    buildPetChoices();
    buildEyePresets();
    buildOutfitSlots();

    behRoaming.checked = Boolean(state.behavior?.roaming);
    behStay.checked = Boolean(state.behavior?.stayInOneSpot);
    behArea.value = state.behavior?.roamArea || 'bottom';
    behActivity.value = state.behavior?.activityLevel || 'normal';
    behSleepMin.value = String(state.behavior?.sleepMinutes ?? 2);
    behSounds.checked = Boolean(state.behavior?.sounds);
    behPersonality.checked = Boolean(state.behavior?.personalityLines);
    behFps.value = String(state.behavior?.fpsCap || 30);

    time24h.checked = Boolean(state.time?.format24h);
    timeChime.checked = Boolean(state.time?.hourlyChime);

    setTop.checked = Boolean(state.settings?.alwaysOnTop ?? true);
    setLogin.checked = Boolean(state.settings?.startAtLogin);
    setPaused.checked = Boolean(state.paused);
    setMulti.value = state.settings?.multiMonitor || 'all';
    setTheme.value = state.settings?.theme || 'system';
    setShortcut.value = state.settings?.shortcut || 'CommandOrControl+Shift+P';

    renderTimers();
    renderEvents();
    renderVoiceSection();
    renderMacros();
    renderBookmarks();
    renderCheatSheet();
    renderHistorySection();
  }

  await syncUI(state);
  await populateMicDevices();
  await loadTTSVoicesList();

  api.onStateChanged((next) => syncUI(next));
  api.onTimersUpdated((list) => {
    state.timers = list || [];
    renderTimers();
  });
  api.onEventsUpdated((list) => {
    state.events = list || [];
    renderEvents();
  });
  api.onVoiceLevel((rms) => {
    if (micTester) return;
    const pct = Math.min(100, Math.round((Number(rms) || 0) * 450));
    voiceLevelBar.style.width = `${pct}%`;
  });
  api.onVoicePartial((partial) => {
    if (partial) voiceLiveTranscript.textContent = `Hearing: ${partial}...`;
  });
  api.onVoiceTranscript((payload) => {
    if (payload?.text) voiceLiveTranscript.textContent = `Last heard: "${payload.text}"`;
  });
  api.onVoiceStatus((st) => {
    voiceStatus = st;
    state.voiceStatus = st;
    renderVoiceSection();
  });
  api.onVoiceDownloadProgress((p) => {
    if (!p) return;
    voiceDlWrap.classList.remove('hidden');
    voiceDlBar.style.width = `${Math.max(0, Math.min(100, p.percent || 0))}%`;
    voiceDlLabel.textContent = p.message || `${p.percent || 0}%`;
  });
  api.onVoiceConfirmPending((pending) => {
    if (pending?.prompt) {
      confirmBannerText.textContent = pending.prompt;
      confirmBanner.classList.remove('hidden');
    } else {
      confirmBanner.classList.add('hidden');
    }
  });
}

initPanel().catch((err) => {
  console.error('PixelPaw settings init error:', err);
});
