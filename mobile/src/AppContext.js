import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from './theme';
import * as Notifications from 'expo-notifications';
import { api } from './api';
import { alertStatus, handleAlarm, notifyNow, setupNotifications, syncNotifications } from './notifications';
import { checkNow, startWatching } from './places';
import { localDate, pendingCheckins } from './routines';
import { useAuth } from './auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { serverUrl } from './api';
import { openTab } from './nav';
import { registerPush } from './notifications';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

/**
 * Holds the Timeline. After every reload it re-syncs local notifications,
 * so anything that changes a reminder only has to call reload().
 * It also runs Smart Location while the app is open (see src/places.js).
 */
const handled = new Set(); // notification responses already acted on

// The last Timeline, profile and budget are kept on the phone, so the app shows them at once
// while the (possibly sleeping) server answers. Fresh data replaces them a moment later.
const cacheKey = (uid) => `remino.cache.v1.${uid}`;
async function readCache(uid) {
  try { const raw = await AsyncStorage.getItem(cacheKey(uid)); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
const pendingWrite = {};
function writeCache(uid, part) {
  if (!uid) return;
  Object.assign(pendingWrite, part);
  clearTimeout(writeCache.t);
  writeCache.t = setTimeout(async () => {
    const old = (await readCache(uid)) || {};
    try { await AsyncStorage.setItem(cacheKey(uid), JSON.stringify({ ...old, ...pendingWrite })); } catch {}
  }, 800);
}

export function AppProvider({ children }) {
  const { user } = useAuth();
  const uid = user && user.uid;
  // Place alerts on this phone: my own items, and shared ones given to me or to anyone.
  const mine = (rs) => rs.filter((r) => !r.assignee || r.assignee === uid);
  const uidRef = useRef(uid);
  uidRef.current = uid;
  const fresh = useRef(false); // true once the server's Timeline has arrived
  const [reminders, setReminders] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [scheduled, setScheduled] = useState(0);
  const [placeWatch, setPlaceWatch] = useState(0); // bump to restart the location watcher
  const ref = useRef([]);
  const [profile, setProfile] = useState(null); // { display_name, photo, streak, best_streak, routines_done, checkins }
  const [alerts, setAlerts] = useState(null);   // { allowed, canAsk, exact, count }: can this phone ring?
  const [budget, setBudget] = useState(null);   // this month's budget summary (see backend services/budget.py)

  const loadBudget = useCallback(async () => {
    try { const b = await api.budget(); setBudget(b); writeCache(uidRef.current, { budget: b }); } catch {}
  }, []);

  /**
   * Save spending. When it brings the month (or its category) near or over a limit, the phone
   * shows an alert straight away; the server also sends it to WhatsApp if a number is linked.
   */
  const addSpending = useCallback(async (e) => {
    const out = await api.addExpense(e);
    if (out.summary.is_current) setBudget(out.summary);
    for (const a of out.alerts || []) {
      try { await notifyNow(a.level === 'over' ? 'Over budget' : 'Close to your budget', a.text, { kind: 'budget' }); } catch {}
    }
    return out;
  }, []);

  const checkAlerts = useCallback(async () => {
    try { setAlerts(await alertStatus()); } catch {}
  }, []);

  const refreshProfile = useCallback(async () => {
    try { const p = await api.me(); setProfile(p); writeCache(uidRef.current, { profile: p }); } catch {}
  }, []);

  const saveProfile = useCallback(async (changes) => {
    const p = await api.updateMe(changes);
    setProfile(p);
    return p;
  }, []);

  /** "Did you do it?" Yes adds to the streak, No resets it. Safe to call twice. */
  const checkin = useCallback(async (routineId, date, done) => {
    const out = await api.checkin(routineId, date, done);
    await refreshProfile();
    return out;
  }, [refreshProfile]);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const items = await api.timeline();
      ref.current = items;
      fresh.current = true;
      setReminders(items);
      setError(null);
      writeCache(uidRef.current, { reminders: items });
      try {
        setScheduled(await syncNotifications(items));
      } catch {
        // Notification problems must never break the timeline.
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Wake the server straight away (a free cloud server sleeps), and show the saved copy meanwhile.
    fetch(`${serverUrl()}/health`).catch(() => {});
    readCache(uidRef.current).then((c) => {
      if (!c) return;
      if (c.reminders && !fresh.current) { ref.current = c.reminders; setReminders(c.reminders); }
      if (c.profile) setProfile((p) => p || c.profile);
      if (c.budget) setBudget((b) => b || c.budget);
    });
    setupNotifications().catch(() => {}).finally(() => { checkAlerts(); registerPush().catch(() => {}); });
    reload();
    refreshProfile();
    loadBudget();
  }, [reload, refreshProfile, checkAlerts, loadBudget]);

  // Yes/No buttons on a "Did you finish ...?" alert, and Stop/Snooze on an alarm.
  useEffect(() => {
    const handle = async (resp) => {
      if (!resp) return;
      const data = (resp.notification && resp.notification.request && resp.notification.request.content.data) || {};
      const key = `${resp.notification && resp.notification.request && resp.notification.request.identifier}:${resp.actionIdentifier}`;
      if (handled.has(key)) return; // the last response is offered again each time the app opens
      handled.add(key);
      if (data.type === 'comment' && data.rid) {
        // A comment on a family item: open the Family tab with that item's comments.
        openTab('Family', { openComment: data.rid, at: Date.now() });
        return;
      }
      if (data.type === 'chat' && data.fid) {
        // A chat message: open the Family tab with that chat (the family chat, or the private chat with the sender).
        openTab('Family', { openChat: data.fid, chatWith: data.with || '', at: Date.now() });
        return;
      }
      if (data.kind === 'alarm') {
        // Snooze rings again in 10 minutes; Stop, or tapping the alarm itself, ends it.
        try { await handleAlarm(data, resp.actionIdentifier === 'snooze' ? 'snooze' : 'stop'); } catch {}
        return;
      }
      if (data.kind !== 'checkin' || !['yes', 'no'].includes(resp.actionIdentifier)) return;
      const when = resp.notification.date ? new Date(resp.notification.date) : new Date();
      try {
        const out = await checkin(data.routineId, localDate(when), resp.actionIdentifier === 'yes');
        if (!out.already_answered) {
          Alert.alert(resp.actionIdentifier === 'yes' ? `Streak: ${out.streak}` : 'Streak reset', resp.actionIdentifier === 'yes' ? (out.point === false ? "Nice work. Today's streak point was already counted." : 'Nice work. Keep it going.') : 'Back to zero. Tomorrow is a new start.');
        }
      } catch (e) {
        Alert.alert('Could not save your answer', e.message);
      }
    };
    let sub = null;
    try {
      sub = Notifications.addNotificationResponseReceivedListener(handle);
      Notifications.getLastNotificationResponseAsync().then(handle).catch(() => {});
    } catch {}
    return () => { try { sub && sub.remove(); } catch {} };
  }, [checkin]);

  // Restart the watcher when the set of place reminders changes.
  const placeKey = reminders.filter((r) => r.place && r.status === 'pending').map((r) => r.id).sort().join(',');
  useEffect(() => {
    let stop = () => {};
    let alive = true;
    startWatching(() => mine(ref.current)).then((fn) => { if (alive) stop = fn; else fn(); });
    return () => { alive = false; stop(); };
  }, [placeKey, placeWatch]);

  // Online dot for family: say "I'm here" every 45 seconds while the app is open, "away" when it is not.
  useEffect(() => {
    if (!user) return undefined;
    let timer = null;
    const here = () => { api.ping().catch(() => {}); };
    const start = () => { if (!timer) { here(); timer = setInterval(here, 45000); } };
    const stop = (leaving) => { if (timer) { clearInterval(timer); timer = null; } if (leaving) api.away().catch(() => {}); };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') start(); else if (st === 'background') stop(true); });
    return () => { stop(false); sub.remove(); };
  }, [user]);

  // Coming back to the app: refresh, and check places once.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        reload();
        refreshProfile();
        loadBudget(); // a new month may have started
        checkAlerts(); // alerts may have been turned on or off in the phone's settings
        checkNow(mine(ref.current)).catch(() => {});
      }
    });
    return () => sub.remove();
  }, [reload, refreshProfile, checkAlerts, loadBudget]);

  const restartPlaces = useCallback(() => setPlaceWatch((n) => n + 1), []);

  // Delete from anywhere (trash button or swipe). An Undo notice stays for 5 seconds.
  const [undo, setUndo] = useState(null);
  const undoTimer = useRef(null);
  const removeReminder = useCallback(async (r) => {
    try {
      await api.deleteReminder(r.id);
    } catch (e) {
      Alert.alert('Could not delete', e.message);
      return false;
    }
    clearTimeout(undoTimer.current);
    setUndo(r);
    undoTimer.current = setTimeout(() => setUndo(null), 5000);
    reload();
    return true;
  }, [reload]);
  const undoDelete = useCallback(async () => {
    const r = undo;
    setUndo(null);
    clearTimeout(undoTimer.current);
    if (!r) return;
    const keep = ['title', 'category', 'due_at', 'timezone', 'notes', 'visibility', 'family_id', 'assignee', 'recurrence',
      'reminder_offsets_min', 'extra', 'place', 'label_type', 'source'];
    const data = {};
    keep.forEach((k) => { if (r[k] !== undefined && r[k] !== null) data[k] = r[k]; });
    try { await api.createReminder(data); reload(); } catch (e) { Alert.alert('Could not bring it back', e.message); }
  }, [undo, reload]);

  return (
    <Ctx.Provider value={{
      reminders, error, loading, reload, scheduled, restartPlaces,
      alerts, checkAlerts,
      budget, setBudget, loadBudget, addSpending,
      profile, refreshProfile, saveProfile, checkin,
      pending: pendingCheckins(reminders, (profile && profile.checkins) || {}),
      removeReminder,
    }}>
      <>
        {children}
        {undo ? (
          <View style={ust.toast} accessibilityLiveRegion="polite">
            <Ionicons name="trash-outline" size={18} color="#FFFFFF" />
            <Text style={ust.text} numberOfLines={1}>Deleted {undo.title}</Text>
            <TouchableOpacity onPress={undoDelete} style={ust.btn} accessibilityRole="button"><Text style={ust.btnText}>Undo</Text></TouchableOpacity>
          </View>
        ) : null}
      </>
    </Ctx.Provider>
  );
}

const ust = StyleSheet.create({
  toast: { position: 'absolute', left: 16, right: 16, bottom: 104, flexDirection: 'row', alignItems: 'center', backgroundColor: '#1C1A30', borderRadius: 16, paddingVertical: 10, paddingLeft: 14, paddingRight: 6, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 10 },
  text: { flex: 1, color: '#FFFFFF', fontSize: 14, fontWeight: '600', marginHorizontal: 10 },
  btn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.pink },
  btnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
});
