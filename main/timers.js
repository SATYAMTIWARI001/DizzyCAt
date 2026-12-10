/**
 * PixelPaw — Persistent Multi-Timer Manager
 * Stores end timestamps in local JSON so active timers survive app restarts.
 */

class TimerManager {
  constructor(store, { onUpdate, onComplete }) {
    this.store = store;
    this.onUpdate = onUpdate || (() => {});
    this.onComplete = onComplete || (() => {});
    this.interval = null;
  }

  startLoop() {
    if (this.interval) return;
    this.interval = setInterval(() => this.tick(), 500);
  }

  stopLoop() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  getTimers() {
    const now = Date.now();
    return (this.store.get().timers || []).map((t) => ({
      ...t,
      remainingMs: t.paused ? t.remainingMs : Math.max(0, t.endsAt - now),
    }));
  }

  addTimer(seconds, label) {
    const sec = Math.max(1, Math.min(24 * 3600, Math.round(Number(seconds) || 0)));
    const now = Date.now();
    const timer = {
      id: `tm_${now}_${Math.random().toString(36).slice(2, 6)}`,
      label: String(label || (sec === 25 * 60 ? 'Pomodoro' : 'Timer')).slice(0, 48),
      durationMs: sec * 1000,
      endsAt: now + sec * 1000,
      paused: false,
      remainingMs: sec * 1000,
    };
    const state = this.store.get();
    state.timers.push(timer);
    this.store.save();
    this.onUpdate(this.getTimers());
    return timer;
  }

  togglePause(id) {
    const state = this.store.get();
    const t = state.timers.find((x) => x.id === id);
    if (!t) return null;
    const now = Date.now();
    if (t.paused) {
      t.paused = false;
      t.endsAt = now + Math.max(1000, t.remainingMs);
    } else {
      t.remainingMs = Math.max(0, t.endsAt - now);
      t.paused = true;
    }
    this.store.save();
    this.onUpdate(this.getTimers());
    return t;
  }

  cancelTimer(id) {
    const state = this.store.get();
    const before = state.timers.length;
    state.timers = state.timers.filter((x) => x.id !== id);
    if (state.timers.length !== before) {
      this.store.save();
      this.onUpdate(this.getTimers());
    }
  }

  tick() {
    const state = this.store.get();
    if (!state.timers || state.timers.length === 0) return;

    const now = Date.now();
    const finished = [];
    const remaining = [];

    for (const t of state.timers) {
      if (t.paused) {
        remaining.push(t);
      } else if (t.endsAt <= now) {
        finished.push(t);
      } else {
        t.remainingMs = t.endsAt - now;
        remaining.push(t);
      }
    }

    if (finished.length > 0) {
      state.timers = remaining;
      this.store.save();
      this.onUpdate(this.getTimers());
      for (const f of finished) {
        this.onComplete(f);
      }
    }
  }
}

module.exports = { TimerManager };
