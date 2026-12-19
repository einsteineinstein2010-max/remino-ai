import React, { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api';
import { useApp } from '../AppContext';
import { AlarmToggle, Button, Field, Pill, Screen, Sheet, TopBar, fmtClock, fmtHHMM, s } from '../components';
import { DAYS, daysLabel, isRoutine, nextStart } from '../routines';
import { colors, fonts } from '../theme';

const SLOT = 30;            // minutes per row
const ROW = 30;             // pixels per row
const SLOTS = 48;           // a whole day
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (slot) => (slot >= SLOTS ? '23:59' : `${pad(Math.floor((slot * SLOT) / 60))}:${pad((slot * SLOT) % 60)}`);
const slotOf = (t) => { const [h, m] = t.split(':').map(Number); return Math.round((h * 60 + m) / SLOT); };

const QUICK = [
  ['Every day', ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']],
  ['Weekdays', ['MO', 'TU', 'WE', 'TH', 'FR']],
  ['Weekends', ['SA', 'SU']],
];

/**
 * Set a routine:
 *   1. pick the hours on a day planner (tap the start, then tap the end)
 *   2. choose the days it repeats (Monday to Sunday)
 * Remino reminds you when it starts and asks "Did you finish it?" when it ends.
 */
export default function RoutineScreen({ onBack }) {
  const { reminders, reload } = useApp();
  const [title, setTitle] = useState('');
  const [start, setStart] = useState(null); // slot index
  const [end, setEnd] = useState(null);     // slot index (exclusive)
  const [days, setDays] = useState([]);
  const [askDays, setAskDays] = useState(false);
  const [alarm, setAlarm] = useState(false);
  const [busy, setBusy] = useState(false);
  const scroller = useRef(null);

  const existing = reminders.filter((r) => r.status === 'pending' && isRoutine(r));

  useEffect(() => {
    // Open the planner at 6 AM, not midnight.
    const t = setTimeout(() => { try { scroller.current && scroller.current.scrollTo({ y: 12 * ROW, animated: false }); } catch {} }, 50);
    return () => clearTimeout(t);
  }, []);

  // First tap: a one-hour block starts there. Tap a later row to stretch or shrink the end to it,
  // tap an earlier row to move the start up.
  const tap = (slot) => {
    if (start === null) {
      setStart(slot);
      setEnd(Math.min(slot + 2, SLOTS));
    } else if (slot < start) {
      setStart(slot);
    } else {
      setEnd(Math.min(slot + 1, SLOTS));
    }
  };

  const nudge = (which, by) => {
    if (start === null) return;
    if (which === 'start') setStart(Math.max(0, Math.min(start + by, end - 1)));
    else setEnd(Math.min(SLOTS, Math.max(end + by, start + 1)));
  };

  const next = () => {
    if (!title.trim()) return Alert.alert('Name your routine', 'For example Gym, Study or Walk.');
    if (start === null) return Alert.alert('Pick the hours', 'Tap the start time on the planner, then tap when it ends.');
    setAskDays(true);
  };

  const toggleDay = (d) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : DAYS.map(([c]) => c).filter((c) => c === d || cur.includes(c))));

  const save = async () => {
    if (days.length === 0) return Alert.alert('Pick at least one day');
    const st = hhmm(start);
    const en = hhmm(end);
    setBusy(true);
    try {
      await api.createReminder({
        title: title.trim(), category: 'habit', source: 'manual',
        due_at: nextStart(days, st),
        recurrence: `FREQ=WEEKLY;BYDAY=${days.join(',')}`,
        reminder_offsets_min: [],
        extra: alarm ? { start: st, end: en, days, alarm: true } : { start: st, end: en, days },
      });
      await reload();
      setAskDays(false);
      Alert.alert('Routine saved', `${daysLabel(days)}: a reminder at ${fmtHHMM(st)}, and at ${fmtHHMM(en)} Remino asks if you did it. Yes adds to your streak.`);
      onBack();
    } catch (e) {
      Alert.alert('Could not save', e.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = (r) => Alert.alert(`Delete ${r.title}?`, 'Your streak stays as it is.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.deleteReminder(r.id); reload(); } catch (e) { Alert.alert('Error', e.message); } } },
  ]);

  return (
    <Screen>
      <TopBar title="Set a routine" onBack={onBack} />
      <View style={local.head}>
        <Field value={title} onChangeText={setTitle} placeholder="Name it: Gym, Study, Walk" />
        <View style={local.summary}>
          <Ionicons name="time-outline" size={18} color={colors.pinkDeep} />
          <Text style={local.summaryText}>
            {start === null ? 'Tap the hour it starts' : `${fmtHHMM(hhmm(start))} to ${fmtHHMM(hhmm(end))}`}
          </Text>
          {start !== null ? (
            <View style={{ flexDirection: 'row' }}>
              <TouchableOpacity onPress={() => nudge('end', -1)} style={local.nudge} accessibilityLabel="End 30 minutes earlier"><Text style={local.nudgeText}>-30m</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => nudge('end', 1)} style={local.nudge} accessibilityLabel="End 30 minutes later"><Text style={local.nudgeText}>+30m</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => { setStart(null); setEnd(null); }} style={local.nudge} accessibilityLabel="Clear the hours"><Ionicons name="close" size={14} color={colors.ink} /></TouchableOpacity>
            </View>
          ) : null}
        </View>
      </View>

      <ScrollView ref={scroller} style={local.planner} contentContainerStyle={{ paddingTop: 14, paddingBottom: 170 }}>
        <View style={{ height: SLOTS * ROW }}>
          {Array.from({ length: SLOTS }, (_, i) => (
            <TouchableOpacity key={i} activeOpacity={0.6} onPress={() => tap(i)} style={[local.row, i % 2 === 0 && local.hourRow]} accessibilityLabel={`Start at ${fmtClock(Math.floor(i / 2), (i % 2) * 30)}`}>
              <Text style={local.hourLabel}>{i % 2 === 0 ? fmtClock(i / 2, 0) : ''}</Text>
              <View style={local.slot} />
            </TouchableOpacity>
          ))}

          {existing.map((r) => {
            const a = slotOf(r.extra.start);
            const b = Math.max(slotOf(r.extra.end), a + 1);
            return (
              <View key={r.id} pointerEvents="none" style={[local.block, local.other, { top: a * ROW + 1, height: (b - a) * ROW - 2 }]}>
                <Text style={local.otherText} numberOfLines={1}>{r.title}, {daysLabel(r.extra.days)}</Text>
              </View>
            );
          })}

          {start !== null ? (
            <View pointerEvents="none" style={[local.block, { top: start * ROW + 1, height: (end - start) * ROW - 2 }]}>
              <Text style={local.blockTitle} numberOfLines={1}>{title.trim() || 'New routine'}</Text>
              {end - start > 1 ? <Text style={local.blockTime}>{fmtHHMM(hhmm(start))} to {fmtHHMM(hhmm(end))}</Text> : null}
            </View>
          ) : null}
        </View>

        {existing.length ? (
          <View style={{ paddingHorizontal: 20, marginTop: 20 }}>
            <Text style={s.fieldLabel}>Your routines (tap to delete)</Text>
            {existing.map((r) => (
              <TouchableOpacity key={r.id} onPress={() => remove(r)} style={local.mine}>
                <Ionicons name="repeat" size={18} color={colors.pinkDeep} />
                <Text style={local.mineText}>{r.title}: {daysLabel(r.extra.days)}, {fmtHHMM(r.extra.start)} to {fmtHHMM(r.extra.end)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={local.footer} pointerEvents="box-none">
        <Button title="Next: choose days" icon="calendar-outline" onPress={next} />
      </View>

      <Sheet visible={askDays} onClose={() => setAskDays(false)} title="Which days?">
        <Text style={[s.muted, { marginBottom: 12 }]}>
          {title.trim()} from {start !== null ? fmtHHMM(hhmm(start)) : ''} to {end !== null ? fmtHHMM(hhmm(end)) : ''}. Tap every day it repeats.
        </Text>
        <View style={s.quickRow}>
          {QUICK.map(([label, list]) => (
            <Pill key={label} small label={label} active={days.length === list.length && list.every((d) => days.includes(d))} onPress={() => setDays(list)} />
          ))}
        </View>
        <View style={local.dayList}>
          {DAYS.map(([code], i) => {
            const on = days.includes(code);
            const full = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][i];
            return (
              <TouchableOpacity key={code} onPress={() => toggleDay(code)} style={[local.dayRow, i > 0 && local.dayDivider]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                <Text style={local.dayName}>{full}</Text>
                <View style={[local.check, on && local.checkOn]}>{on ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}</View>
              </TouchableOpacity>
            );
          })}
        </View>
        <AlarmToggle value={alarm} onChange={setAlarm} style={{ marginTop: 14 }} />
        <Button title={busy ? 'Saving...' : 'Save routine'} onPress={save} disabled={busy} />
      </Sheet>
    </Screen>
  );
}

const local = StyleSheet.create({
  head: { paddingHorizontal: 20 },
  summary: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.pinkSoft, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 10 },
  summaryText: { flex: 1, marginLeft: 8, fontSize: 15, fontWeight: '700', color: colors.pinkDeep },
  nudge: { backgroundColor: colors.surface, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, marginLeft: 6 },
  nudgeText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  planner: { flex: 1, backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  row: { height: ROW, flexDirection: 'row', alignItems: 'flex-start' },
  hourRow: { borderTopWidth: 1, borderTopColor: colors.line },
  hourLabel: { width: 70, textAlign: 'right', paddingRight: 10, fontSize: 12, fontWeight: '600', color: colors.muted, marginTop: -8, backgroundColor: 'transparent' },
  slot: { flex: 1 },
  block: { position: 'absolute', left: 78, right: 14, borderRadius: 12, backgroundColor: colors.pink, paddingHorizontal: 12, paddingVertical: 4, justifyContent: 'center' },
  blockTitle: { fontFamily: fonts.serif, fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  blockTime: { fontSize: 13, color: 'rgba(255,255,255,0.92)', marginTop: 1 },
  other: { backgroundColor: colors.lavenderSoft, borderLeftWidth: 4, borderLeftColor: colors.lavender },
  otherText: { fontSize: 13, fontWeight: '600', color: colors.ink },
  footer: { position: 'absolute', left: 20, right: 20, bottom: 96 },
  mine: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.tintQuiet, borderRadius: 14, padding: 12, marginBottom: 8 },
  mineText: { flex: 1, marginLeft: 10, fontSize: 14, color: colors.ink },
  dayList: { backgroundColor: colors.surface, borderRadius: 22, paddingHorizontal: 16, marginTop: 4 },
  dayRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  dayDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  dayName: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.ink },
  check: { width: 28, height: 28, borderRadius: 9, borderWidth: 2, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.pink, borderColor: colors.pink },
});
