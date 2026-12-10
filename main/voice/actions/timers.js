/**
 * PixelPaw — Timer Voice Actions
 */

function formatSpokenDuration(seconds) {
  const s = Math.max(1, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const remS = s % 60;
  const parts = [];
  if (h > 0) parts.push(`${h} ${h === 1 ? 'hour' : 'hours'}`);
  if (m > 0) parts.push(`${m} ${m === 1 ? 'minute' : 'minutes'}`);
  if (remS > 0 && h === 0) parts.push(`${remS} ${remS === 1 ? 'second' : 'seconds'}`);
  return parts.join(' and ') || `${s} seconds`;
}

function handleTimerActions(intent, slots, ctx) {
  const { timers, windows, broadcastAll, store } = ctx;

  switch (intent) {
    case 'timer.add':
    case 'timer.pomodoro': {
      const secs = slots.seconds || 300;
      const label = slots.label || (intent === 'timer.pomodoro' ? 'Pomodoro' : 'Timer');
      const created = timers.addTimer(secs, label);
      broadcastAll();
      windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'happy' });
      return {
        ok: true,
        speech: `Meow! ${label} set for ${formatSpokenDuration(secs)}.`,
        undoAction: { type: 'timer.cancel', id: created.id },
      };
    }

    case 'timer.status': {
      const list = timers.getTimers();
      if (!list.length) {
        return { ok: true, speech: 'You have no active timers right now.' };
      }
      const first = list[0];
      const remSec = Math.max(0, Math.ceil(first.remainingMs / 1000));
      return {
        ok: true,
        speech: `${first.label} has ${formatSpokenDuration(remSec)} left${first.paused ? ', paused' : ''}.`,
      };
    }

    case 'timer.extend': {
      const state = store.get();
      const first = (state.timers || [])[0];
      if (!first) {
        const created = timers.addTimer(slots.seconds || 300, 'Timer');
        broadcastAll();
        return {
          ok: true,
          speech: `No timer was running, so I started a new one for ${formatSpokenDuration(slots.seconds || 300)}.`,
          undoAction: { type: 'timer.cancel', id: created.id },
        };
      }
      const addMs = (slots.seconds || 300) * 1000;
      if (first.paused) first.remainingMs += addMs;
      else first.endsAt += addMs;
      first.durationMs += addMs;
      store.save();
      timers.onUpdate(timers.getTimers());
      broadcastAll();
      return { ok: true, speech: `Added ${formatSpokenDuration(slots.seconds || 300)} to ${first.label}.` };
    }

    case 'timer.pause': {
      const list = timers.getTimers();
      if (!list.length) return { ok: true, speech: 'No active timers to pause.' };
      const target = list[0];
      const wantPause = slots.action !== 'resume';
      if (Boolean(target.paused) === wantPause) {
        return { ok: true, speech: `${target.label} is already ${wantPause ? 'paused' : 'running'}.` };
      }
      timers.togglePause(target.id);
      broadcastAll();
      return { ok: true, speech: `${target.label} ${wantPause ? 'paused' : 'resumed'}.` };
    }

    case 'timer.cancel': {
      const list = timers.getTimers();
      if (!list.length) return { ok: true, speech: 'There are no active timers to stop.' };
      for (const t of list) timers.cancelTimer(t.id);
      broadcastAll();
      return { ok: true, speech: 'Cancelled active timers.' };
    }

    default:
      return null;
  }
}

module.exports = { handleTimerActions, formatSpokenDuration };
