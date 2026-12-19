import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { currentPrefs } from './prefs';
import { alarmSound, ensureChannels, reminderSound } from './sounds';
import { logNow, logPlanned } from './inbox';
import { isPayment, payAmount, rupeesExact } from './money';
import { api } from './api';

Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    // A chat message for the chat that is open on screen right now: no banner, it is already visible.
    const d = (n && n.request && n.request.content && n.request.content.data) || {};
    const quiet = (d.type === 'chat' && global.__REMINO_CHAT_OPEN === `${d.fid}:${d.with || ''}`) // family chat or one private chat
      || (d.type === 'comment' && global.__REMINO_COMMENTS_OPEN === d.rid);           // that item's comments are open
    return { shouldShowAlert: !quiet, shouldShowBanner: !quiet, shouldShowList: !quiet, shouldPlaySound: !quiet, shouldSetBadge: false };
  },
});

/** Family chat alerts when Remino is closed: give the server this phone's Expo push token.
 *  Works only in the installed app (APK) with the Firebase key set up in EAS; elsewhere it quietly does nothing. */
export async function registerPush() {
  if (Platform.OS !== 'android') return null;
  try {
    await Notifications.setNotificationChannelAsync('chat', { name: 'Family chat', importance: Notifications.AndroidImportance.HIGH });
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return null;
    const Constants = require('expo-constants').default;
    const projectId = (Constants.expoConfig && Constants.expoConfig.extra && Constants.expoConfig.extra.eas && Constants.expoConfig.extra.eas.projectId)
      || (Constants.easConfig && Constants.easConfig.projectId);
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    if (token) await api.savePushToken(token);
    return token;
  } catch {
    return null; // no Firebase key yet, or offline: the chat still works, just without alerts
  }
}

// "Did you go to Gym?" alerts carry two buttons. Tapping one opens Remino, which saves the answer.
export const CHECKIN_CATEGORY = 'routine-checkin';
// "Remind me with alarm": the alert rings at alarm volume and again every minute (ALARM_RINGS more
// times) until Stop, Snooze, or the reminder is marked done.
export const ALARM_CATEGORY = 'remino-alarm';
export const ALARM_RINGS = 4;
export const SNOOZE_MIN = 10;
const ALARM_KEY = 'remino.alarms.v1';
const JS_DAY = { SU: 1, MO: 2, TU: 3, WE: 4, TH: 5, FR: 6, SA: 7 }; // expo weekly triggers: 1 = Sunday
const LISTS = ['grocery', 'inventory', 'memory'];
const STARTS = ['exam', 'event', 'appointment', 'travel']; // "Starts at 3 pm" instead of "Due at 3 pm"
const MORNING = 9; // a date without a time alerts at 9 am, not at midnight
const MAX_ALERTS = 60; // Remino is Android-only; Android allows about 500 waiting alerts, 60 keeps syncing quick
const DAY_MS = 86400000;
const pad = (n) => String(n).padStart(2, '0');

export async function setupNotifications() {
  try {
    await Notifications.setNotificationCategoryAsync(CHECKIN_CATEGORY, [
      { identifier: 'yes', buttonTitle: 'Yes, I did it', options: { opensAppToForeground: true } },
      { identifier: 'no', buttonTitle: 'No', options: { opensAppToForeground: true } },
    ]);
    await Notifications.setNotificationCategoryAsync(ALARM_CATEGORY, [
      { identifier: 'stop', buttonTitle: 'Stop', options: { opensAppToForeground: true } },
      { identifier: 'snooze', buttonTitle: `Snooze ${SNOOZE_MIN} min`, options: { opensAppToForeground: true } },
    ]);
  } catch {
    // Buttons are a bonus: without them, tapping the alert opens the question in the app.
  }
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('reminders', {
      name: 'Reminders',
      importance: Notifications.AndroidImportance.HIGH,
    });
    await ensureChannels();
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

// ------------------------------------------------------------------ when
/** A reminder saved with a date but no time is stored at 00:00. */
const isDateOnly = (d) => d.getHours() === 0 && d.getMinutes() === 0;
const startOfDay = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

function clock(d) {
  const h = d.getHours();
  const m = d.getMinutes();
  if (currentPrefs().h24) return `${pad(h)}:${pad(m)}`;
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'am' : 'pm'}`;
}

/** "today", "tomorrow", "on Monday", "on 25 Dec", counted from the day of `from`. */
function dayWord(target, from) {
  const n = Math.round((startOfDay(target) - startOfDay(from)) / DAY_MS);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  const d = new Date(target);
  if (n > 1 && n < 7) return `on ${d.toLocaleDateString('en-IN', { weekday: 'long' })}`;
  return `on ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
}

/** How the alert describes the due time: "now", "in 30 minutes", "today at 7:00 pm", "tomorrow". */
function whenPhrase(due, at) {
  if (isDateOnly(due)) return dayWord(due.getTime(), at);
  const ms = due.getTime() - at;
  if (ms < 60000) return 'now';
  if (ms < 3600000) return `in ${Math.round(ms / 60000)} minutes`;
  return `${dayWord(due.getTime(), at)} at ${clock(due)}`;
}

/** ["Today", "7:00 pm"], ["Tomorrow", "9:00 am"] or ["Mon 23 Nov", "10:00 am"] for lists of alerts. */
export function alertDayTime(at, now = Date.now()) {
  const n = Math.round((startOfDay(at) - startOfDay(now)) / DAY_MS);
  const d = new Date(at);
  const day = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return [day, clock(d)];
}

/**
 * Every future alert for one dated reminder, soonest first: the lead times it asks for
 * (reminder_offsets_min, for example 1 day before) and ALWAYS one at the reminder's own time.
 * Dates without a time alert at 9 am on the day (and 9 am on each day before), never at midnight.
 * The backend sends naive local times; JS reads those as the phone's own time.
 */
export function alertTimes(r, now = Date.now()) {
  if (!r || !r.due_at || LISTS.includes(r.category)) return [];
  const due = new Date(r.due_at);
  if (isNaN(due.getTime())) return [];
  const offs = [...new Set([0, ...(r.reminder_offsets_min || [])])].filter((x) => typeof x === 'number' && x >= 0);
  const seen = new Set();
  const out = [];
  for (const off of offs) {
    const at = isDateOnly(due)
      ? new Date(due.getFullYear(), due.getMonth(), due.getDate() - Math.floor(off / 1440), MORNING, 0).getTime()
      : due.getTime() - off * 60000;
    if (at > now && !seen.has(at)) {
      seen.add(at);
      out.push({ at, off });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** "You will get an alert today at 7:00 pm." for the soonest alert among new reminders. */
export function nextAlertText(items, now = Date.now()) {
  const dated = (items || []).filter((r) => r && r.status !== 'done' && r.due_at && !r.recurrence && !LISTS.includes(r.category));
  if (!dated.length) return '';
  const times = dated.flatMap((r) => alertTimes(r, now).map((a) => ({ at: a.at, alarm: !!(r.extra && r.extra.alarm) && a.off === 0 })));
  if (!times.length) return 'No alert is set: that time has already passed.';
  const first = times.reduce((a, b) => (b.at < a.at ? b : a));
  return `You will get ${first.alarm ? 'an alarm' : 'an alert'} ${dayWord(first.at, now)} at ${clock(new Date(first.at))}.`;
}

/** Notification text. Subscriptions ask whether you still want it, before money is taken. */
function bodyFor(r, at) {
  const ex = r.extra || {};
  const due = new Date(r.due_at);
  const when = whenPhrase(due, at);
  const soon = when === 'now' || when === 'today';
  const price = payAmount(r) ? ` (${rupeesExact(payAmount(r))})` : '';
  const pay = payAmount(r) ? ` Pay ${rupeesExact(payAmount(r))}.` : '';
  if (r.category === 'subscription') {
    if (ex.trial) return `Free trial ends ${when}. Cancel ${soon ? 'now' : 'before then'} if you do not want to pay${price}.`;
    return soon ? `Renews ${when}${price}.` : `Renews ${when}${price}. Still using it? Cancel before then if not.`;
  }
  if (r.category === 'food_expiry') return `Label date is ${when}. Check it before you use it.`;
  if (STARTS.includes(r.category)) return `Starts ${when}.`;
  return `Due ${when}.${isPayment(r) ? pay : ''}`;
}

// ------------------------------------------------------------- scheduling
let lastPlan = []; // what the last sync scheduled, soonest first (shown in Profile > Reminder alerts)

/** The alerts Remino has set on this phone: [{ title, body, at }], soonest first. */
export function getPlannedAlerts() {
  return lastPlan.slice();
}

// ------------------------------------------------------------------ alarms
// Alarms that were stopped or snoozed, kept so the next sync (which cancels and re-sets
// every alert) does not ring them again. { stopped: { "<id>@<base ms>": ms }, snoozed: { id: ms } }
let alarmState = null;

async function loadAlarmState(now) {
  if (!alarmState) {
    try { alarmState = JSON.parse((await AsyncStorage.getItem(ALARM_KEY)) || 'null'); } catch {}
    alarmState = alarmState || { stopped: {}, snoozed: {} };
  }
  const old = now - 2 * DAY_MS; // forget anything older than two days
  for (const k of Object.keys(alarmState.stopped)) if (alarmState.stopped[k] < old) delete alarmState.stopped[k];
  for (const k of Object.keys(alarmState.snoozed)) if (alarmState.snoozed[k] < old) delete alarmState.snoozed[k];
  return alarmState;
}

async function saveAlarmState() {
  try { await AsyncStorage.setItem(ALARM_KEY, JSON.stringify(alarmState)); } catch {}
}

const ringId = (id, base, n) => `alarm:${id}:${base}:${n}`;

/** The ring times of one alarm that starts at `base`: base, then every minute ALARM_RINGS more times. */
export function ringTimes(base) {
  return Array.from({ length: ALARM_RINGS + 1 }, (_, n) => ({ n, at: base + n * 60000 }));
}

/** Stop or snooze a ringing alarm (from the alert's buttons, or tapping it). */
export async function handleAlarm(data, action, now = Date.now()) {
  if (!data || data.kind !== 'alarm' || !data.id) return;
  await loadAlarmState(now);
  const base = Number(data.base);
  alarmState.stopped[`${data.id}@${base}`] = now;
  if (action === 'snooze') alarmState.snoozed[data.id] = now + SNOOZE_MIN * 60000;
  await saveAlarmState();
  for (const { n } of ringTimes(base)) {
    try { await Notifications.cancelScheduledNotificationAsync(ringId(data.id, base, n)); } catch {}
    try { await Notifications.dismissNotificationAsync(ringId(data.id, base, n)); } catch {}
  }
  if (action === 'snooze' && lastReminders) syncNotifications(lastReminders, true);
}

// ------------------------------------------------------------- routines
function nextWeekly(code, h, m, now) {
  for (let i = 0; i < 8; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() + i);
    d.setHours(h, m, 0, 0);
    if (d.getDay() + 1 === JS_DAY[code] && d.getTime() > now) return d.getTime();
  }
  return null;
}

function nextDaily(h, m, now) {
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

let lastReminders = null;

async function scheduleAll(reminders) {
  await Notifications.cancelAllScheduledNotificationsAsync();
  await ensureChannels();
  const now = Date.now();
  const state = await loadAlarmState(now);
  const tone = reminderSound();
  const alarm = alarmSound();
  const plan = [];
  const dated = [];
  let repeating = 0;

  for (const r of reminders) {
    if (r.status !== 'pending' || !r.due_at || LISTS.includes(r.category)) continue;
    const ex = r.extra || {};
    const loud = !!ex.alarm;
    const snd = loud ? alarm : tone;
    const alarmBits = loud ? { categoryIdentifier: ALARM_CATEGORY, priority: 'max' } : {};
    if (r.recurrence && ex.start && ex.end && Array.isArray(ex.days)) {
      // Routines: an alert when it starts (an alarm if asked), and "Did you ...?" when it ends.
      const [sh, sm] = ex.start.split(':').map(Number);
      const [eh, em] = ex.end.split(':').map(Number);
      for (const d of ex.days) {
        if (!JS_DAY[d] || repeating >= 40) continue;
        repeating += 2;
        await Notifications.scheduleNotificationAsync({
          content: { title: r.title, body: `Starts now, until ${ex.end}`, data: { id: r.id, kind: loud ? 'routine-alarm' : 'routine' }, sound: snd.sound, ...(loud ? { priority: 'max' } : {}) },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: JS_DAY[d], hour: sh, minute: sm, channelId: snd.channelId },
        });
        await Notifications.scheduleNotificationAsync({
          content: {
            title: `Did you finish "${r.title}"?`,
            body: 'Yes adds to your streak. No resets it to zero.',
            data: { id: r.id, routineId: r.id, kind: 'checkin' },
            categoryIdentifier: CHECKIN_CATEGORY,
            sound: tone.sound,
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: JS_DAY[d], hour: eh, minute: em, channelId: tone.channelId },
        });
        const start = nextWeekly(d, sh, sm, now);
        if (start) plan.push({ title: r.title, body: `Starts now, until ${ex.end}`, at: start, alarm: loud });
      }
      continue;
    }
    if (r.recurrence === 'FREQ=DAILY') {
      // Daily habits: one repeating alert at the same time every day.
      const t = new Date(r.due_at);
      if (repeating < 40) {
        repeating += 1;
        await Notifications.scheduleNotificationAsync({
          content: { title: r.title, body: 'Your daily routine', data: { id: r.id }, sound: snd.sound, ...(loud ? { priority: 'max' } : {}) },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: t.getHours(), minute: t.getMinutes(), channelId: snd.channelId },
        });
        plan.push({ title: r.title, body: 'Your daily routine', at: nextDaily(t.getHours(), t.getMinutes(), now), alarm: loud });
      }
      continue;
    }
    if (r.recurrence) continue;

    const due = new Date(r.due_at);
    for (const a of alertTimes(r, now - (loud ? ALARM_RINGS * 60000 : 0))) {
      if (!(loud && a.off === 0)) {
        if (a.at > now) dated.push({ r, at: a.at, snd: tone });
        continue;
      }
      // The alarm itself: rings at the due time, then every minute until stopped.
      for (const ring of ringTimes(a.at)) {
        if (ring.at > now && !state.stopped[`${r.id}@${a.at}`]) dated.push({ r, at: ring.at, snd: alarm, ring: ring.n, base: a.at, bits: alarmBits });
      }
    }
    // A snoozed alarm rings again SNOOZE_MIN later, with its own rings.
    const snoozeAt = state.snoozed[r.id];
    if (loud && snoozeAt && !state.stopped[`${r.id}@${snoozeAt}`] && snoozeAt > due.getTime() - 60000) {
      for (const ring of ringTimes(snoozeAt)) {
        if (ring.at > now) dated.push({ r, at: ring.at, snd: alarm, ring: ring.n, base: snoozeAt, bits: alarmBits, snoozed: true });
      }
    }
  }

  dated.sort((a, b) => a.at - b.at);
  const room = Math.max(20, MAX_ALERTS - repeating);
  for (const d of dated.slice(0, room)) {
    const { r, at } = d;
    const isAlarm = d.ring !== undefined;
    const body = !isAlarm ? bodyFor(r, at)
      : d.ring === 0 ? `${d.snoozed ? 'Snoozed alarm. ' : ''}${bodyFor(r, Math.min(at, new Date(r.due_at).getTime()))} Tap Stop to end the alarm.`
        : `Alarm still ringing (${d.ring} of ${ALARM_RINGS}). Tap Stop, or Snooze for ${SNOOZE_MIN} minutes.`;
    await Notifications.scheduleNotificationAsync({
      ...(isAlarm ? { identifier: ringId(r.id, d.base, d.ring) } : {}),
      content: {
        title: isAlarm ? `Alarm: ${r.title}` : r.title,
        body,
        data: isAlarm ? { id: r.id, kind: 'alarm', base: d.base } : { id: r.id },
        sound: d.snd.sound,
        ...(d.bits || {}),
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: d.snd.channelId },
    });
    if (!isAlarm || d.ring === 0) plan.push({ title: r.title, body, at, alarm: isAlarm });
  }
  lastPlan = plan.sort((a, b) => a.at - b.at);
  logPlanned(lastPlan, now).catch(() => {}); // the bell on Home lists them once they go off
  return Math.min(dated.length, room) + repeating;
}

// One sync at a time: if the Timeline changes while alerts are being set, sync again with the
// newest list afterwards (two syncs running together could cancel or double each other's alerts).
let running = null;
let queued = null;

/**
 * Re-schedules local notifications for every pending reminder.
 * Cancel-all-then-reschedule keeps the phone in sync with the Timeline (and avoids duplicates).
 * Local notifications work offline and in Expo Go. Returns how many alerts are set.
 */
// Setting 60 alerts takes a moment, so a sync is skipped when nothing that affects the alerts
// changed (same reminders, same sounds) and the last one was under 30 minutes ago.
let lastSig = null;
let lastSyncAt = 0;
let lastCount = 0;
function signature(reminders) {
  const p = currentPrefs();
  const keys = reminders
    .filter((r) => r.status === 'pending' && r.due_at)
    .map((r) => `${r.id}|${r.due_at}|${r.title}|${r.status}|${(r.reminder_offsets_min || []).join(',')}|${r.recurrence || ''}|${JSON.stringify(r.extra || {})}`)
    .sort();
  return `${p.tone}|${p.alarmTone}|${keys.join(';')}`;
}

export function syncNotifications(reminders, force = false) {
  lastReminders = reminders;
  const sig = signature(reminders);
  if (!force && !running && sig === lastSig && Date.now() - lastSyncAt < 30 * 60000) return Promise.resolve(lastCount);
  queued = reminders;
  if (!running) {
    running = (async () => {
      let count = 0;
      try {
        while (queued) {
          const list = queued;
          queued = null;
          count = await scheduleAll(list);
          lastSig = signature(list);
          lastSyncAt = Date.now();
          lastCount = count;
        }
      } finally {
        running = null;
      }
      return count;
    })();
  }
  return running;
}

// ------------------------------------------------------------ phone checks
/**
 * Can this phone show Remino's alerts?
 * allowed: notifications permission. exact: Android "Alarms & reminders" (null when unknown).
 * count: alerts the phone has saved right now.
 */
export async function alertStatus() {
  const out = { allowed: false, canAsk: true, exact: null, count: null };
  try {
    const p = await Notifications.getPermissionsAsync();
    out.allowed = !!p.granted;
    out.canAsk = p.canAskAgain !== false;
  } catch {}
  if (Platform.OS === 'android' && typeof Notifications.getExactAlarmPermissionsAsync === 'function') {
    try { out.exact = !!(await Notifications.getExactAlarmPermissionsAsync()).granted; } catch {}
  }
  try { out.count = (await Notifications.getAllScheduledNotificationsAsync()).length; } catch {}
  return out;
}

/** Ask for permission to show alerts. If the phone will not ask again, open the app's settings. */
export async function allowAlerts() {
  try {
    const p = await Notifications.requestPermissionsAsync();
    if (p.granted) return true;
    if (p.canAskAgain === false) await Linking.openSettings();
  } catch {
    try { await Linking.openSettings(); } catch {}
  }
  return false;
}

/** Android: open "Alarms & reminders" so alerts come on the minute instead of a few minutes late. */
export async function allowExactTiming() {
  try {
    if (typeof Notifications.requestExactAlarmPermissionsAsync === 'function') {
      return !!(await Notifications.requestExactAlarmPermissionsAsync()).granted;
    }
  } catch {}
  try { await Linking.openSettings(); } catch {}
  return false;
}

/** Shows a notification straight away (used by Smart Location when you reach a place). */
export async function notifyNow(title, body, data = {}) {
  const snd = reminderSound();
  await Notifications.scheduleNotificationAsync({
    content: { title, body, data, sound: snd.sound },
    trigger: Platform.OS === 'android' ? { channelId: snd.channelId } : null,
  });
  logNow(title, body, data.kind || 'info').catch(() => {});
}

/** Fires in 5 seconds. Use it on a real phone to prove notifications work before the demo. */
export async function sendTestNotification() {
  await Notifications.scheduleNotificationAsync({
    content: { title: 'Remino test', body: 'Notifications are working.', sound: reminderSound().sound },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5, channelId: reminderSound().channelId },
  });
}
