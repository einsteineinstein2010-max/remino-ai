// The bell on Home: every alert from the last 7 days, and how many you have not seen yet.
// Alerts are planned on the phone, so the list is kept here too: when alerts are set, their
// times are saved; once a time has passed, that alert shows in the bell.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'remino.inbox.v1';
const SEEN_KEY = 'remino.inbox.seen';
const WEEK = 7 * 24 * 3600 * 1000;
const MAX = 300;

let items = null; // [{ id, title, body, at, kind }]
let seen = 0;
const listeners = new Set();

async function load() {
  if (items) return;
  try {
    const [a, b] = await Promise.all([AsyncStorage.getItem(KEY), AsyncStorage.getItem(SEEN_KEY)]);
    items = a ? JSON.parse(a) : [];
    seen = Number(b) || 0;
  } catch {
    items = [];
  }
}

async function save() {
  try { await AsyncStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX))); } catch {}
  listeners.forEach((fn) => { try { fn(); } catch {} });
}

const prune = (now) => { items = items.filter((x) => x.at >= now - WEEK).sort((a, b) => b.at - a.at); };

/**
 * After alerts are set: keep the alerts that already went off, and replace the upcoming ones
 * with the new plan (a reminder that was deleted or done no longer shows up later).
 * plan: [{ title, body, at, alarm }]
 */
export async function logPlanned(plan, now = Date.now()) {
  await load();
  const past = items.filter((x) => x.at <= now);
  const future = plan.filter((p) => p.at > now).map((p) => ({
    id: `${p.title}@${p.at}`, title: p.title, body: p.body, at: p.at, kind: p.alarm ? 'alarm' : 'reminder',
  }));
  items = [...past, ...future];
  prune(now);
  await save();
}

/** An alert shown straight away (budget alerts, tests). */
export async function logNow(title, body, kind = 'info', now = Date.now()) {
  await load();
  items.unshift({ id: `${title}@${now}`, title, body, at: now, kind });
  prune(now);
  await save();
}

/** Alerts that went off in the last 7 days, newest first. */
export async function inboxItems(now = Date.now()) {
  await load();
  return items.filter((x) => x.at <= now && x.at >= now - WEEK).sort((a, b) => b.at - a.at);
}

export async function unseenCount(now = Date.now()) {
  const list = await inboxItems(now);
  return list.filter((x) => x.at > seen).length;
}

export async function markAllSeen(now = Date.now()) {
  await load();
  seen = now;
  try { await AsyncStorage.setItem(SEEN_KEY, String(now)); } catch {}
  listeners.forEach((fn) => { try { fn(); } catch {} });
}

export async function lastSeen() { await load(); return seen; }

export async function clearInbox() {
  items = [];
  try { await AsyncStorage.multiRemove([KEY, SEEN_KEY]); } catch {}
  listeners.forEach((fn) => { try { fn(); } catch {} });
}

/** Call fn whenever the list or the seen time changes. Returns an unsubscribe function. */
export function onInboxChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
