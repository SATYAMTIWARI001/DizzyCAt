/**
 * PixelPaw — Calendar & Reminder Voice Actions
 */

async function handleCalendarActions(intent, slots, ctx) {
  const { calendar, timers, store, broadcastAll, windows } = ctx;

  switch (intent) {
    case 'calendar.add': {
      const res = await calendar.addNaturalEvent(slots.text);
      if (!res?.ok) {
        return { ok: false, speech: res?.error || 'Could not understand that event date or time.' };
      }
      broadcastAll();
      windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'happy' });
      const when = new Date(res.event.startISO).toLocaleString([], {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: !store.get().time?.format24h,
      });
      return {
        ok: true,
        speech: `Added ${res.event.title} for ${when}, and opened the calendar invite.`,
        undoAction: { type: 'calendar.delete', id: res.event.id },
      };
    }

    case 'calendar.remind': {
      if (slots.seconds) {
        const label = (slots.title || 'Reminder').slice(0, 42);
        const created = timers.addTimer(slots.seconds, label);
        broadcastAll();
        return {
          ok: true,
          speech: `Got it! I will remind you to ${label} in ${Math.max(1, Math.round(slots.seconds / 60))} minutes.`,
          undoAction: { type: 'timer.cancel', id: created.id },
        };
      }
      const res = await calendar.addNaturalEvent(slots.text);
      if (!res?.ok) {
        return { ok: false, speech: res?.error || 'When should I remind you?' };
      }
      broadcastAll();
      return {
        ok: true,
        speech: `Reminder saved for ${res.event.title}.`,
        undoAction: { type: 'calendar.delete', id: res.event.id },
      };
    }

    case 'calendar.agenda': {
      const events = store.get().events || [];
      const now = Date.now();
      const upcoming = events
        .filter((ev) => new Date(ev.startISO).getTime() >= now - 15 * 60 * 1000)
        .sort((a, b) => new Date(a.startISO) - new Date(b.startISO))
        .slice(0, 3);
      if (!upcoming.length) {
        return { ok: true, speech: 'Your schedule is clear! No upcoming events.' };
      }
      const hour12 = !store.get().time?.format24h;
      const summary = upcoming
        .map((ev) => {
          const dt = new Date(ev.startISO).toLocaleString([], {
            weekday: 'short',
            hour: 'numeric',
            minute: '2-digit',
            hour12,
          });
          return `${ev.title} at ${dt}`;
        })
        .join(', and ');
      return { ok: true, speech: `Coming up: ${summary}.` };
    }

    case 'calendar.delete_last': {
      const events = store.get().events || [];
      if (!events.length) return { ok: true, speech: 'You have no saved events to delete.' };
      const last = events[events.length - 1];
      calendar.deleteEvent(last.id);
      broadcastAll();
      return { ok: true, speech: `Removed event "${last.title}".` };
    }

    default:
      return null;
  }
}

module.exports = { handleCalendarActions };
