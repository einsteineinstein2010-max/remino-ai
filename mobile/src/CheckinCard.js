import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from './AppContext';
import { Panel, SectionTitle } from './components';
import { currentPrefs } from './prefs';
import { colors } from './theme';

/** "06:00", "07:00" -> "6-7 am" (or "06:00-07:00" with 24-hour time), short enough for one line. */
function span(start = '0:00', end = '0:00') {
  if (currentPrefs().h24) return `${start}–${end}`;
  const part = (hhmm, mer) => {
    const [h, m] = hhmm.split(':').map(Number);
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${mer ? (h < 12 ? ' am' : ' pm') : ''}`;
  };
  const same = (Number(start.split(':')[0]) < 12) === (Number(end.split(':')[0]) < 12);
  return `${part(start, !same)}–${part(end, true)}`;
}

/** "Did you finish Gym?" for every routine that finished and has no answer yet. One row each. */
export default function CheckinCards() {
  const { pending, checkin } = useApp();
  const [busy, setBusy] = useState(null);
  if (!pending || pending.length === 0) return null;

  const answer = async (p, done) => {
    setBusy(`${p.routine.id}:${p.date}`);
    try {
      const out = await checkin(p.routine.id, p.date, done);
      if (!out.already_answered) {
        Alert.alert(
          done ? `Streak: ${out.streak} 🔥` : 'Streak reset to 0',
          done ? (out.point === false ? "Nice work. You already got today's streak point, so this one counts as a routine done." : 'Nice work. Keep it going.') : 'Tomorrow is a new start.',
        );
      }
    } catch (e) {
      Alert.alert('Could not save your answer', e.message);
    } finally {
      setBusy(null);
    }
  };

  const list = pending.slice(0, 3);
  return (
    <>
      <SectionTitle count={list.length}>Did you finish?</SectionTitle>
      <Panel inset={68}>
        {list.map((p) => {
          const key = `${p.routine.id}:${p.date}`;
          const ex = p.routine.extra || {};
          return (
            <View key={key} style={st.row}>
              <View style={st.icon}><Ionicons name="flame" size={18} color={colors.onMark} /></View>
              <View style={{ flex: 1 }}>
                <Text style={st.title} numberOfLines={1}>{p.routine.title}</Text>
                <Text style={st.when} numberOfLines={1}>{p.yesterday ? 'Yesterday' : 'Today'}, {span(ex.start, ex.end)}</Text>
              </View>
              <TouchableOpacity disabled={busy === key} onPress={() => answer(p, true)} style={[st.btn, st.yes]} accessibilityRole="button" accessibilityLabel={`Yes, I finished ${p.routine.title} ${p.yesterday ? 'yesterday' : 'today'}`}>
                <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                <Text style={st.yesText}>Yes</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={busy === key} onPress={() => answer(p, false)} style={[st.btn, st.no]} accessibilityRole="button" accessibilityLabel={`No, I did not finish ${p.routine.title} ${p.yesterday ? 'yesterday' : 'today'}`}>
                <Text style={st.noText}>No</Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </Panel>
    </>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14 },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.mark, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  title: { fontSize: 16, fontWeight: '700', color: colors.ink },
  when: { fontSize: 13, color: colors.muted, marginTop: 2 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 40, borderRadius: 999, paddingHorizontal: 14 },
  yes: { backgroundColor: '#1D8358', marginLeft: 8 },
  yesText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', marginLeft: 4 },
  no: { backgroundColor: colors.tint, marginLeft: 6 },
  noText: { color: colors.ink, fontSize: 14, fontWeight: '700' },
});
