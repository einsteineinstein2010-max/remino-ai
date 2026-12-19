// Routines: something you do at set hours on chosen weekdays (Gym, 5-7 PM, Mon/Wed/Fri).
// Saved as a reminder with category "habit", recurrence "FREQ=WEEKLY;BYDAY=MO,WE,FR" and
// extra { start: "17:00", end: "19:00", days: ["MO", "WE", "FR"] }.

export const DAYS = [
  ['MO', 'Mon'], ['TU', 'Tue'], ['WE', 'Wed'], ['TH', 'Thu'], ['FR', 'Fri'], ['SA', 'Sat'], ['SU', 'Sun'],
];
const JS_TO_CODE = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']; // Date.getDay() order

const pad = (n) => String(n).padStart(2, '0');
export const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

export function isRoutine(r) {
  const ex = r.extra || {};
  return r.category === 'habit' && !!r.recurrence && !!ex.start && !!ex.end && Array.isArray(ex.days);
}

/** "Mon, Wed, Fri", "Every day", "Weekdays" or "Weekends". */
export function daysLabel(days) {
  const set = new Set(days);
  if (set.size === 7) return 'Every day';
  if (set.size === 5 && ['MO', 'TU', 'WE', 'TH', 'FR'].every((d) => set.has(d))) return 'Weekdays';
  if (set.size === 2 && set.has('SA') && set.has('SU')) return 'Weekends';
  return DAYS.filter(([c]) => set.has(c)).map(([, l]) => l).join(', ');
}

/** The next time this routine starts (used as the reminder's due_at). */
export function nextStart(days, start, from = new Date()) {
  const mins = toMin(start);
  for (let i = 0; i < 8; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, Math.floor(mins / 60), mins % 60);
    if (days.includes(JS_TO_CODE[d.getDay()]) && d.getTime() > from.getTime()) {
      return `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
    }
  }
  return null;
}

/**
 * Routines that have finished (today or yesterday) and are still waiting for
 * "Did you do it?". `checkins` comes from the profile: { "<id>:<YYYY-MM-DD>": true|false }.
 */
export function pendingCheckins(reminders, checkins = {}, now = new Date()) {
  const out = [];
  for (const r of reminders) {
    if (r.status !== 'pending' || !isRoutine(r)) continue;
    const created = r.created_at ? new Date(r.created_at).getTime() : 0;
    for (const back of [0, 1]) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
      if (!r.extra.days.includes(JS_TO_CODE[day.getDay()])) continue;
      const end = toMin(r.extra.end);
      const endAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(end / 60), end % 60).getTime();
      if (endAt > now.getTime() || endAt < created) continue; // not finished yet, or made after it ended
      const date = localDate(day);
      if (checkins[`${r.id}:${date}`] !== undefined) continue;
      out.push({ routine: r, date, yesterday: back === 1 });
    }
  }
  return out;
}

export function routineSpan(r, fmt) {
  const ex = r.extra || {};
  return `${daysLabel(ex.days || [])}, ${fmt(ex.start)} to ${fmt(ex.end)}`;
}
