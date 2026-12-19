// Habits & Routines (My Life > Personal): your streak, "Did you finish?" check-ins and routines.
// The streak lives here and in Profile, not on Home.
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api';
import { useApp } from '../AppContext';
import CheckinCards from '../CheckinCard';
import { BOTTOM_SPACE, Button, Panel, Screen, SectionTitle, TopBar, fmtHHMM, fmtTime } from '../components';
import { isRoutine, localDate, routineSpan } from '../routines';
import { colors, fonts } from '../theme';
import RoutineScreen from './RoutineScreen';

const FLAME = '#E8890C';

/** The last 7 days, oldest first: { label, date, state: 'yes' | 'no' | null }. */
function lastWeek(checkins = {}, now = new Date()) {
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const date = localDate(d);
    const answers = Object.entries(checkins).filter(([k]) => k.endsWith(`:${date}`)).map(([, v]) => v);
    out.push({
      date,
      label: i === 0 ? 'Today' : d.toLocaleDateString('en-IN', { weekday: 'short' }).slice(0, 3),
      state: answers.includes(true) ? 'yes' : answers.includes(false) ? 'no' : null,
    });
  }
  return out;
}

export default function HabitsScreen({ onBack }) {
  const { reminders, profile, reload } = useApp();
  const [setting, setSetting] = useState(false);
  if (setting) return <RoutineScreen onBack={() => setSetting(false)} />;

  const streak = profile ? profile.streak : 0;
  const best = profile ? profile.best_streak : 0;
  const done = profile ? profile.routines_done : 0;
  const week = lastWeek((profile && profile.checkins) || {});
  const mine = reminders.filter((r) => r.status === 'pending' && r.category === 'habit' && r.recurrence);

  const remove = (r) => Alert.alert(`Delete ${r.title}?`, 'Your streak stays as it is.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.deleteReminder(r.id); reload(); } catch (e) { Alert.alert('Error', e.message); } } },
  ]);

  return (
    <Screen>
      <TopBar title="Habits & Routines" onBack={onBack} />
      <ScrollView contentContainerStyle={local.content}>
        <View style={local.card} accessible accessibilityLabel={`Streak ${streak} ${streak === 1 ? 'day' : 'days'}. Best ${best}. Routines done ${done}.`}>
          <View style={local.top}>
            <View style={local.flame}><Ionicons name="flame" size={34} color="#FFFFFF" /></View>
            <View style={{ flex: 1, marginLeft: 16 }}>
              <Text style={local.big}>{streak ? `${streak}-day streak` : 'No streak yet'}</Text>
              <Text style={local.sub}>
                {streak ? `Best: ${best} ${best === 1 ? 'day' : 'days'}. Routines done: ${done}.` : 'Finish a routine and tap Yes to start one.'}
              </Text>
            </View>
          </View>
          <View style={local.week}>
            {week.map((d) => (
              <View key={d.date} style={local.day}>
                <View style={[local.dot, d.state === 'yes' && local.dotYes, d.state === 'no' && local.dotNo]}>
                  {d.state === 'yes' ? <Ionicons name="flame" size={15} color="#FFFFFF" /> : d.state === 'no' ? <Ionicons name="close" size={14} color={colors.red} /> : null}
                </View>
                <Text style={[local.dayText, d.label === 'Today' && { color: colors.ink, fontWeight: '800' }]}>{d.label}</Text>
              </View>
            ))}
          </View>
          <Text style={local.rule}>A Yes adds one point a day. A No sets the streak back to 0.</Text>
        </View>

        <CheckinCards />

        <SectionTitle count={mine.length || undefined}>Your routines</SectionTitle>
        {mine.length ? (
          <Panel inset={66}>
            {mine.map((r) => (
              <View key={r.id} style={local.row}>
                <View style={local.rowIcon}><Ionicons name={isRoutine(r) ? 'repeat' : 'sunny-outline'} size={18} color={FLAME} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={local.rowTitle} numberOfLines={1}>{r.title}</Text>
                  <Text style={local.rowSub} numberOfLines={1}>{isRoutine(r) ? routineSpan(r, fmtHHMM) : `Every day at ${fmtTime(r.due_at)}`}</Text>
                </View>
                {r.extra && r.extra.alarm ? <Ionicons name="alarm" size={18} color={colors.pinkDeep} style={{ marginRight: 12 }} accessibilityLabel="Rings as an alarm" /> : null}
                <TouchableOpacity onPress={() => remove(r)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={`Delete ${r.title}`}>
                  <Ionicons name="trash-outline" size={19} color={colors.faint} />
                </TouchableOpacity>
              </View>
            ))}
          </Panel>
        ) : (
          <View style={local.empty}><Text style={local.emptyText}>Set the hours and days for something you do often: gym, study, a walk. Remino reminds you when it starts and asks if you did it.</Text></View>
        )}
        <Button icon="flame-outline" title="Set a routine" onPress={() => setSetting(true)} style={{ marginTop: 12 }} />
      </ScrollView>
    </Screen>
  );
}

const local = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: BOTTOM_SPACE },
  card: { backgroundColor: colors.surface, borderRadius: 28, padding: 18 },
  top: { flexDirection: 'row', alignItems: 'center' },
  flame: { width: 64, height: 64, borderRadius: 32, backgroundColor: FLAME, alignItems: 'center', justifyContent: 'center' },
  big: { fontFamily: fonts.serif, fontSize: 26, fontWeight: '800', color: colors.ink, letterSpacing: -0.5 },
  sub: { fontSize: 14, color: colors.inkSoft, marginTop: 3, lineHeight: 19 },
  week: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
  day: { alignItems: 'center', width: 40 },
  dot: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center' },
  dotYes: { backgroundColor: FLAME },
  dotNo: { backgroundColor: colors.redSoft },
  dayText: { fontSize: 12, color: colors.muted, marginTop: 5, fontWeight: '600' },
  rule: { fontSize: 12.5, color: colors.muted, marginTop: 14, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 14 },
  rowIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.amberSoft, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  rowTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  rowSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  empty: { backgroundColor: colors.surface, borderRadius: 20, padding: 16 },
  emptyText: { fontSize: 14.5, color: colors.muted, lineHeight: 20, textAlign: 'center' },
});
