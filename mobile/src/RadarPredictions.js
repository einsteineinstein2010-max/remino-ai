import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Panel, SectionTitle } from './components';
import { colors } from './theme';

const KEY = 'remino.radarDismissed.v1';
const ICON = { pattern: 'repeat', yearly: 'refresh-circle-outline', renewal: 'card-outline', deadline: 'alarm-outline', prepare: 'school-outline', warranty: 'shield-checkmark-outline' };
const SHOW = 2;

async function loadDismissed() {
  try { return new Set(JSON.parse((await AsyncStorage.getItem(KEY)) || '[]')); } catch { return new Set(); }
}

/**
 * Remino Radar: what you might forget. Suggestions come from patterns in your own
 * records (see backend services/predict.py). "Add reminder" saves the suggested reminder.
 * Renders its own heading so the whole section disappears when there is nothing to say.
 */
export default function RadarPredictions({ items, onAdd, collapsed, onToggle }) {
  const [hidden, setHidden] = useState(new Set());
  const [busy, setBusy] = useState(null);
  const [added, setAdded] = useState(new Set());
  useEffect(() => { loadDismissed().then(setHidden); }, []);

  const dismiss = async (id) => {
    const next = new Set(hidden); next.add(id); setHidden(next);
    try { await AsyncStorage.setItem(KEY, JSON.stringify([...next].slice(-200))); } catch {}
  };
  const add = async (sg) => {
    setBusy(sg.id);
    try { await onAdd(sg.suggested); setAdded(new Set([...added, sg.id])); } finally { setBusy(null); }
  };

  const list = (items || []).filter((sg) => !hidden.has(sg.id));
  if (!list.length) return null;
  return (
    <>
      <SectionTitle count={list.length} collapsed={collapsed} onToggle={onToggle}>Remino Radar</SectionTitle>
      {collapsed ? null : (
        <>
          <Text style={st.lead}>Things you might forget, worked out from your own records.</Text>
          <Panel inset={62}>
            {list.slice(0, SHOW).map((sg) => {
              const done = added.has(sg.id);
              return (
                <View key={sg.id} style={st.item}>
                  <View style={st.icon}><Ionicons name={ICON[sg.kind] || 'pulse-outline'} size={18} color={colors.pinkDeep} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={st.title}>{sg.title}</Text>
                    <Text style={[st.detail, done && { color: colors.ok }]}>{done ? 'Reminder added.' : sg.detail}</Text>
                    {done ? null : (
                      <View style={st.actions}>
                        {sg.suggested ? (
                          <TouchableOpacity style={st.addBtn} onPress={() => add(sg)} disabled={busy === sg.id} accessibilityRole="button" accessibilityLabel={`Add reminder: ${sg.suggested.title}`}>
                            <Ionicons name="add" size={16} color="#FFFFFF" />
                            <Text style={st.addText}>{busy === sg.id ? 'Adding...' : 'Add reminder'}</Text>
                          </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity style={st.dismiss} onPress={() => dismiss(sg.id)} accessibilityRole="button" accessibilityLabel={`Dismiss: ${sg.title}`}>
                          <Text style={st.dismissText}>{sg.suggested ? 'Not now' : 'Got it'}</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                </View>
              );
            })}
          </Panel>
          {list.length > SHOW ? <Text style={st.more}>{list.length - SHOW} more after you answer these.</Text> : null}
        </>
      )}
    </>
  );
}

const st = StyleSheet.create({
  lead: { fontSize: 13, color: colors.muted, marginTop: -6, marginBottom: 10, lineHeight: 18 },
  item: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 14, paddingHorizontal: 14 },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12, marginTop: 1 },
  title: { fontSize: 15, fontWeight: '700', color: colors.ink, lineHeight: 20 },
  detail: { fontSize: 14, color: colors.muted, marginTop: 3, lineHeight: 19 },
  actions: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  addBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.pink, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, marginRight: 6 },
  addText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF', marginLeft: 4 },
  dismiss: { paddingHorizontal: 10, paddingVertical: 8 },
  dismissText: { fontSize: 14, fontWeight: '700', color: colors.muted },
  more: { fontSize: 13, color: colors.muted, marginTop: 8, textAlign: 'center' },
});
