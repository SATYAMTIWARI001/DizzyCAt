/**
 * PixelPaw — Allowlisted Action Dispatcher & Undo Handler
 */

const { handleTimeAndPetActions } = require('./pet');
const { handleTimerActions } = require('./timers');
const { handleCalendarActions } = require('./calendar');
const { handleAppActions } = require('./apps');
const { handleSystemActions, setSystemVolume } = require('./system');

async function executeAllowedIntent(intent, slots, ctx) {
  if (intent === 'macro.run' && slots.macro) {
    const steps = Array.isArray(slots.macro.steps) ? slots.macro.steps : [];
    const results = [];
    for (const stepText of steps.slice(0, 8)) {
      const parsed = ctx.parser.parse(stepText, {
        asrConfidence: 1.0,
        bookmarks: ctx.store.get().voice?.bookmarks || {},
      });
      if (!parsed || parsed.intent === 'unknown' || parsed.intent === 'blocked' || parsed.intent === 'macro.run') {
        continue;
      }
      const checked = ctx.validate(parsed);
      if (checked.ok) {
        const res = await dispatchSingle(parsed.intent, checked.slots, ctx);
        if (res?.ok) results.push(res);
      }
    }
    return {
      ok: results.length > 0,
      speech: results.length > 0 ? `Ran macro "${slots.macro.trigger}" (${results.length} actions).` : 'Macro had no runnable actions.',
    };
  }

  return dispatchSingle(intent, slots, ctx);
}

async function dispatchSingle(intent, slots, ctx) {
  return (
    handleTimeAndPetActions(intent, slots, ctx) ||
    handleTimerActions(intent, slots, ctx) ||
    (await handleCalendarActions(intent, slots, ctx)) ||
    (await handleAppActions(intent, slots, ctx)) ||
    (await handleSystemActions(intent, slots, ctx)) ||
    { ok: false, speech: 'Unknown action.' }
  );
}

async function executeUndoAction(undoAction, ctx) {
  if (!undoAction || !undoAction.type) return { ok: false, speech: 'Nothing to undo.' };
  const { store, timers, calendar, broadcastAll } = ctx;

  switch (undoAction.type) {
    case 'system.volume_set':
      await setSystemVolume(undoAction.level);
      return { ok: true, speech: `Restored volume to ${undoAction.level} percent.` };
    case 'system.mute':
      return handleSystemActions('system.volume_step', { action: 'mute' }, ctx);
    case 'system.unmute':
      return handleSystemActions('system.volume_step', { action: 'unmute' }, ctx);
    case 'pet.size':
      store.update({ sizes: { [undoAction.petType]: undoAction.size } });
      broadcastAll();
      return { ok: true, speech: `Restored size to ${undoAction.size} percent.` };
    case 'pet.outfits':
      store.update({ outfits: undoAction.outfits });
      broadcastAll();
      return { ok: true, speech: 'Restored previous outfit.' };
    case 'pet.fur':
      store.update({ furPattern: undoAction.furPattern });
      broadcastAll();
      return { ok: true, speech: 'Restored previous fur pattern.' };
    case 'pet.switch':
      store.update({ petType: undoAction.petType });
      broadcastAll();
      return { ok: true, speech: `Switched back to ${undoAction.petType}.` };
    case 'timer.cancel':
      timers.cancelTimer(undoAction.id);
      broadcastAll();
      return { ok: true, speech: 'Cancelled that timer.' };
    case 'calendar.delete':
      calendar.deleteEvent(undoAction.id);
      broadcastAll();
      return { ok: true, speech: 'Removed that event.' };
    default:
      return { ok: false, speech: 'This action cannot be undone automatically.' };
  }
}

module.exports = { executeAllowedIntent, executeUndoAction };
