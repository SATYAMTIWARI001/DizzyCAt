/**
 * PixelPaw — Voice & Laptop Control Safety Layer
 *
 * Enforces:
 *  - Strict allowlist of registered action handlers (no generic shell execution or eval)
 *  - Rejection of shell metacharacters & injection payloads (e.g., `;`, `&&`, `$(`, backticks)
 *  - Slot validation (apps verified against AppIndex, URLs restricted to http/https, clamped numbers)
 *  - Danger classification:
 *      LOW    — pet, timers, time, open app, volume, read-only system info
 *      MEDIUM — close app, screenshot, open URL, lock screen (announces before executing)
 *      HIGH   — shutdown, restart, sleep computer, force quit (ALWAYS requires confirmation)
 *  - Local Command History with Undo metadata
 */

const DANGER_LEVELS = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
};

// Pattern blocking shell operators, subshells, chaining, and path escapes
const INJECTION_RE = /[;&|`$<>\\]|\$\(|\r|\n|\.\.[/\\]|\b(rm\s+-rf|del\s+\/|format\s+[a-z]:|sudo|powershell|bash\s+-c|sh\s+-c)\b/i;

const ALLOWED_FOLDERS = new Set(['downloads', 'documents', 'desktop', 'pictures', 'screenshots']);

function hasUnsafeShellSyntax(value) {
  if (typeof value !== 'string') return false;
  return INJECTION_RE.test(value);
}

function sanitizeSafeUrl(rawUrl) {
  let candidate = String(rawUrl || '').trim();
  if (!candidate || hasUnsafeShellSyntax(candidate)) return null;
  if (!/^https?:\/\//i.test(candidate)) {
    // Allow bare domains like "github.com" -> "https://github.com"
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/[^\s]*)?$/i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function clampNumber(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function validateIntentAndSlots(parsed, { appIndex, bookmarks = {}, allowedIntents = new Set() } = {}) {
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'Empty intent payload.' };
  }

  // Raw transcript injection screening before slot extraction is trusted
  if (parsed.raw && hasUnsafeShellSyntax(parsed.raw)) {
    return { ok: false, blocked: true, reason: 'Blocked unsafe command characters.' };
  }

  if (!allowedIntents.has(parsed.intent)) {
    return { ok: false, reason: `Action "${parsed.intent}" is not in the PixelPaw allowlist.` };
  }

  const slots = { ...(parsed.slots || {}) };

  // Validate string slots against shell metacharacters unless it's plain search/event/dictation text
  const freeTextIntents = new Set(['calendar.add', 'calendar.remind', 'web.search', 'timer.add', 'system.dictate']);
  for (const [k, v] of Object.entries(slots)) {
    if (typeof v === 'string' && !freeTextIntents.has(parsed.intent) && hasUnsafeShellSyntax(v)) {
      return { ok: false, blocked: true, reason: `Blocked unsafe characters in parameter "${k}".` };
    }
  }

  // Intent-specific strict validation
  if (parsed.intent === 'apps.open' || parsed.intent === 'apps.close') {
    if (parsed.intent === 'apps.close' && slots.currentWindow) {
      return { ok: true, slots, dangerLevel: DANGER_LEVELS.MEDIUM };
    }
    const query = String(slots.appName || '').trim();
    if (!query || hasUnsafeShellSyntax(query)) {
      return { ok: false, blocked: true, reason: 'Invalid application name.' };
    }
    if (appIndex) {
      const match = appIndex.findBestMatch(query);
      if (!match) {
        return {
          ok: false,
          notFound: true,
          reason: `I could not find "${query}" in your installed apps. Say "refresh apps" to rescan.`,
        };
      }
      slots.app = match.app;
      slots.appName = match.app.name;
    }
  }

  if (parsed.intent === 'web.open') {
    const key = String(slots.target || '').trim().toLowerCase();
    const bookmarked = bookmarks[key];
    const safeUrl = sanitizeSafeUrl(bookmarked || slots.url || key);
    if (!safeUrl) {
      return { ok: false, blocked: true, reason: 'Only safe http or https websites can be opened.' };
    }
    slots.url = safeUrl;
  }

  if (parsed.intent === 'web.search') {
    const query = String(slots.query || '').trim();
    if (!query) return { ok: false, reason: 'What should I search for?' };
    slots.url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  }

  if (parsed.intent === 'files.open_folder') {
    const folder = String(slots.folder || '').trim().toLowerCase();
    if (!ALLOWED_FOLDERS.has(folder)) {
      return { ok: false, blocked: true, reason: `Folder "${folder}" is outside allowed shortcuts.` };
    }
    slots.folder = folder;
  }

  if (parsed.intent === 'system.volume_set') {
    slots.level = clampNumber(slots.level, 0, 100, 50);
  }

  if (parsed.intent === 'pet.size_set') {
    slots.size = clampNumber(slots.size, 50, 300, 100);
  }

  if (parsed.intent === 'timer.add' || parsed.intent === 'timer.extend') {
    slots.seconds = clampNumber(slots.seconds, 1, 24 * 3600, 300);
  }

  // Danger determination (HIGH is immutable regardless of user confirmation setting)
  let dangerLevel = parsed.dangerLevel || DANGER_LEVELS.LOW;
  if (parsed.intent === 'apps.close' && slots.force) {
    dangerLevel = DANGER_LEVELS.HIGH;
  }
  if (['system.power_shutdown', 'system.power_restart', 'system.power_sleep'].includes(parsed.intent)) {
    dangerLevel = DANGER_LEVELS.HIGH;
  }

  return { ok: true, slots, dangerLevel };
}

function needsConfirmation(dangerLevel, confirmationPolicy = 'high') {
  if (dangerLevel === DANGER_LEVELS.HIGH) return true; // HIGH ALWAYS confirms
  if (confirmationPolicy === 'all') return true;
  if (confirmationPolicy === 'medium' && dangerLevel === DANGER_LEVELS.MEDIUM) return true;
  return false;
}

class CommandHistory {
  constructor(store, maxEntries = 200) {
    this.store = store;
    this.maxEntries = maxEntries;
  }

  list() {
    return this.store.get().voiceHistory || [];
  }

  record({ heardText, intent, slots, dangerLevel, result, ok, undoAction = null }) {
    const state = this.store.get();
    if (!Array.isArray(state.voiceHistory)) state.voiceHistory = [];
    const entry = {
      id: `vh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      heardText: String(heardText || '').slice(0, 200),
      intent: String(intent || ''),
      summary: summarizeSlots(intent, slots),
      dangerLevel: dangerLevel || DANGER_LEVELS.LOW,
      result: String(result || '').slice(0, 200),
      ok: Boolean(ok),
      undoAction: undoAction || null,
      undone: false,
    };
    state.voiceHistory.unshift(entry);
    if (state.voiceHistory.length > this.maxEntries) {
      state.voiceHistory = state.voiceHistory.slice(0, this.maxEntries);
    }
    this.store.save();
    return entry;
  }

  markUndone(id) {
    const state = this.store.get();
    const item = (state.voiceHistory || []).find((x) => x.id === id);
    if (item) {
      item.undone = true;
      item.undoAction = null;
      this.store.save();
    }
    return item || null;
  }

  clear() {
    const state = this.store.get();
    state.voiceHistory = [];
    this.store.save();
  }
}

function summarizeSlots(intent, slots = {}) {
  if (slots.appName) return `${intent} (${slots.appName})`;
  if (slots.label && slots.seconds) return `${intent} (${slots.label}, ${slots.seconds}s)`;
  if (slots.level !== undefined) return `${intent} (${slots.level}%)`;
  if (slots.url) return `${intent} (${slots.url})`;
  if (slots.folder) return `${intent} (${slots.folder})`;
  return intent;
}

module.exports = {
  DANGER_LEVELS,
  ALLOWED_FOLDERS,
  hasUnsafeShellSyntax,
  sanitizeSafeUrl,
  clampNumber,
  validateIntentAndSlots,
  needsConfirmation,
  CommandHistory,
};
