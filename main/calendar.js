/**
 * PixelPaw — Local Calendar & RFC 5545 .ics Exporter
 * Uses chrono-node for offline natural-language date parsing, saves events in
 * local JSON, exports .ics files with 10-minute VALARM, opens via shell.openPath,
 * and triggers 10-minute-before, at-time, and hourly chime alerts.
 */

const fs = require('fs');
const path = require('path');
const chrono = require('chrono-node');
const { shell } = require('electron');

function formatICSDateUTC(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    date.getUTCFullYear() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  );
}

function escapeICSText(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function extractTitle(rawText, matchedDateText) {
  let title = rawText.replace(matchedDateText, ' ').replace(/\s+/g, ' ').trim();
  title = title.replace(/^(at|on|for|by|the)\s+/i, '').replace(/\s+(at|on|for|by)$/i, '').trim();
  return title || 'PixelPaw Event';
}

function buildICSContent(event) {
  const start = new Date(event.startISO);
  const end = new Date(event.endISO);
  const now = new Date();
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//PixelPaw//Desktop Pet Companion//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:${event.id}@pixelpaw.local`,
      `DTSTAMP:${formatICSDateUTC(now)}`,
      `DTSTART:${formatICSDateUTC(start)}`,
      `DTEND:${formatICSDateUTC(end)}`,
      `SUMMARY:${escapeICSText(event.title)}`,
      'DESCRIPTION:Created locally by PixelPaw',
      'BEGIN:VALARM',
      'TRIGGER:-PT10M',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeICSText(event.title)} starts in 10 minutes`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n') + '\r\n'
  );
}

class CalendarManager {
  constructor(store, { onEventsChange, onReminder, onHourlyChime }) {
    this.store = store;
    this.onEventsChange = onEventsChange || (() => {});
    this.onReminder = onReminder || (() => {});
    this.onHourlyChime = onHourlyChime || (() => {});
    this.scheduler = null;
    this.lastChimeHour = -1;
  }

  startScheduler() {
    if (this.scheduler) return;
    this.scheduler = setInterval(() => this.checkReminders(), 15000);
  }

  stopScheduler() {
    if (this.scheduler) {
      clearInterval(this.scheduler);
      this.scheduler = null;
    }
  }

  writeICSFile(event) {
    const icsPath = path.join(this.store.eventsDir, `${event.id}.ics`);
    fs.writeFileSync(icsPath, buildICSContent(event), 'utf8');
    event.icsPath = icsPath;
    return icsPath;
  }

  async addNaturalEvent(rawText, { openInApp = true } = {}) {
    if (typeof rawText !== 'string' || !rawText.trim()) {
      return { ok: false, error: 'Enter an event like "Dentist tomorrow 3pm" or "Exam 15 Dec 10:30".' };
    }

    const trimmed = rawText.trim().slice(0, 240);
    const parsed = chrono.parse(trimmed, new Date(), { forwardDate: true });
    if (!parsed || parsed.length === 0) {
      return {
        ok: false,
        error: 'Could not find a date or time. Try "Dentist tomorrow 3pm" or "Exam 15 Dec 10:30".',
      };
    }

    const match = parsed[0];
    const start = match.start.date();
    const end = match.end ? match.end.date() : new Date(start.getTime() + 60 * 60 * 1000);
    const title = extractTitle(trimmed, match.text);
    const id = `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const event = {
      id,
      title,
      startISO: start.toISOString(),
      endISO: end.toISOString(),
      icsPath: '',
      reminded10m: false,
      remindedAtTime: false,
    };

    try {
      this.writeICSFile(event);
    } catch (err) {
      return { ok: false, error: `Failed to write .ics file: ${err.message}` };
    }

    const state = this.store.get();
    state.events.push(event);
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    state.events = state.events.filter((e) => new Date(e.endISO).getTime() >= cutoff);
    this.store.save();
    this.onEventsChange(state.events);

    let openWarning = null;
    if (openInApp) {
      openWarning = await this.openICS(event.icsPath);
    }

    return { ok: true, event, openWarning };
  }

  async updateEvent(id, { title, startISO }) {
    const state = this.store.get();
    const evt = state.events.find((e) => e.id === id);
    if (!evt) return { ok: false, error: 'Event not found' };

    if (typeof title === 'string' && title.trim()) {
      evt.title = title.trim().slice(0, 120);
    }
    if (typeof startISO === 'string' && !Number.isNaN(Date.parse(startISO))) {
      const prevDur = Math.max(15 * 60 * 1000, new Date(evt.endISO).getTime() - new Date(evt.startISO).getTime());
      const nextStart = new Date(startISO);
      evt.startISO = nextStart.toISOString();
      evt.endISO = new Date(nextStart.getTime() + prevDur).toISOString();
      evt.reminded10m = false;
      evt.remindedAtTime = false;
    }

    try {
      this.writeICSFile(evt);
    } catch (err) {
      return { ok: false, error: err.message };
    }

    this.store.save();
    this.onEventsChange(state.events);
    return { ok: true, event: evt };
  }

  deleteEvent(id) {
    const state = this.store.get();
    const target = state.events.find((e) => e.id === id);
    state.events = state.events.filter((e) => e.id !== id);
    if (target?.icsPath) {
      try {
        if (fs.existsSync(target.icsPath)) fs.unlinkSync(target.icsPath);
      } catch {
        // Non-fatal cleanup
      }
    }
    this.store.save();
    this.onEventsChange(state.events);
    return { ok: true };
  }

  async reexportEvent(id) {
    const state = this.store.get();
    const evt = state.events.find((e) => e.id === id);
    if (!evt) return { ok: false, error: 'Event not found' };
    try {
      const p = this.writeICSFile(evt);
      this.store.save();
      const warning = await this.openICS(p);
      return { ok: true, icsPath: p, openWarning: warning };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async openICS(icsPath) {
    try {
      const resolved = path.resolve(icsPath);
      if (!resolved.startsWith(path.resolve(this.store.eventsDir))) {
        return 'Blocked opening path outside PixelPaw events directory.';
      }
      const errMsg = await shell.openPath(resolved);
      if (errMsg) {
        return `Saved .ics locally, but no default calendar app opened (${errMsg}).`;
      }
      return null;
    } catch (err) {
      return `Saved .ics locally, could not open calendar app (${err.message}).`;
    }
  }

  checkReminders() {
    const state = this.store.get();
    const now = new Date();
    const nowMs = now.getTime();
    let changed = false;

    for (const evt of state.events) {
      const startMs = new Date(evt.startISO).getTime();
      const diffMs = startMs - nowMs;

      if (!evt.reminded10m && diffMs <= 10 * 60 * 1000 && diffMs > 60 * 1000) {
        evt.reminded10m = true;
        changed = true;
        const mins = Math.max(1, Math.round(diffMs / 60000));
        this.onReminder({
          title: 'Upcoming Event',
          body: `"${evt.title}" starts in ${mins} min`,
          event: evt,
        });
      }

      if (!evt.remindedAtTime && diffMs <= 15 * 1000 && diffMs >= -90 * 1000) {
        evt.remindedAtTime = true;
        changed = true;
        this.onReminder({
          title: 'Event Starting Now',
          body: `"${evt.title}" is starting now!`,
          event: evt,
        });
      }
    }

    if (changed) {
      this.store.save();
      this.onEventsChange(state.events);
    }

    if (state.time?.hourlyChime && now.getMinutes() === 0 && now.getHours() !== this.lastChimeHour) {
      this.lastChimeHour = now.getHours();
      this.onHourlyChime(now);
    }
  }
}

module.exports = { CalendarManager };
