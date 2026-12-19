import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { Sheet } from './components';
import { inboxItems, lastSeen, markAllSeen, onInboxChange, unseenCount } from './inbox';
import { colors } from './theme';

const ICON = { alarm: 'alarm', reminder: 'notifications', budget: 'wallet', info: 'information-circle', checkin: 'flame' };

function dayLabel(ms) {
  const d = new Date(ms);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
}
const fullWhen = (ms) => new Date(ms).toLocaleString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
const timeOf = (ms) => new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Home: a bell with the number of alerts you have not looked at. Tap it to see the last 7 days. */
export default function NotificationBell() {
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState([]);
  const [seenAt, setSeenAt] = useState(0);
  const [openId, setOpenId] = useState(null); // the alert opened to read in full

  const refresh = useCallback(() => { unseenCount().then(setCount).catch(() => {}); }, []);
  useFocusEffect(useCallback(() => {
    refresh();
    const t = setInterval(refresh, 30000); // an alert going off while Home is open
    return () => clearInterval(t);
  }, [refresh]));
  useEffect(() => onInboxChange(refresh), [refresh]);

  const show = async () => {
    const [items, seen] = await Promise.all([inboxItems(), lastSeen()]);
    setList(items); setSeenAt(seen); setOpen(true);
    markAllSeen();
  };

  let lastDay = null;
  return (
    <>
      <TouchableOpacity onPress={show} activeOpacity={0.85} style={st.bell}
        accessibilityRole="button" accessibilityLabel={count ? `Notifications, ${count} new` : 'Notifications'}>
        <Ionicons name="notifications" size={22} color={colors.ink} />
        {count ? (
          <View style={st.badge}><Text style={st.badgeText}>{count > 99 ? '99+' : count}</Text></View>
        ) : null}
      </TouchableOpacity>

      <Sheet visible={open} expandable onClose={() => { setOpen(false); setOpenId(null); refresh(); }} title="Notifications">
        <Text style={st.lead}>Every alert from the last 7 days. Tap one to read all of it, drag up for full screen.</Text>
        {list.length ? list.map((n) => {
          const day = dayLabel(n.at);
          const head = day !== lastDay ? day : null;
          lastDay = day;
          const isNew = n.at > seenAt;
          const opened = openId === n.id;
          return (
            <View key={n.id}>
              {head ? <Text style={st.day}>{head}</Text> : null}
              <TouchableOpacity activeOpacity={0.85} onPress={() => setOpenId(opened ? null : n.id)} style={[st.row, isNew && st.rowNew, opened && st.rowOpen]}
                accessibilityRole="button" accessibilityState={{ expanded: opened }} accessibilityLabel={`${n.title}. ${n.body || ''}`}>
                <View style={[st.icon, n.kind === 'alarm' && { backgroundColor: colors.redSoft }]}>
                  <Ionicons name={ICON[n.kind] || 'notifications'} size={18} color={n.kind === 'alarm' ? colors.red : colors.pinkDeep} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={st.title} numberOfLines={opened ? undefined : 2}>{n.title}</Text>
                  {n.body ? <Text style={st.body} numberOfLines={opened ? undefined : 2}>{n.body}</Text> : null}
                  {opened ? <Text style={st.when}>{fullWhen(n.at)}</Text> : null}
                </View>
                <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
                  <Text style={st.time}>{timeOf(n.at)}</Text>
                  {isNew ? <View style={st.dot} /> : null}
                  <Ionicons name={opened ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} style={{ marginTop: 8 }} />
                </View>
              </TouchableOpacity>
            </View>
          );
        }) : (
          <View style={st.empty}>
            <Ionicons name="notifications-off-outline" size={30} color={colors.faint} />
            <Text style={st.emptyText}>No alerts in the last 7 days.</Text>
          </View>
        )}
      </Sheet>
    </>
  );
}

const st = StyleSheet.create({
  bell: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginRight: 10, elevation: 3, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  badge: { position: 'absolute', top: 4, right: 3, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.ink, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.surface },
  badgeText: { color: colors.surface, fontSize: 10.5, fontWeight: '800' },
  lead: { fontSize: 14, color: colors.muted, marginBottom: 4 },
  day: { fontSize: 14, fontWeight: '800', color: colors.inkSoft, marginTop: 14, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: colors.surface, borderRadius: 16, padding: 12, marginBottom: 8 },
  rowNew: { borderWidth: 1.5, borderColor: colors.pink },
  rowOpen: { backgroundColor: colors.tintQuiet },
  when: { fontSize: 12.5, color: colors.muted, marginTop: 8 },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  title: { fontSize: 15, fontWeight: '800', color: colors.ink },
  body: { fontSize: 13.5, color: colors.inkSoft, marginTop: 2, lineHeight: 19 },
  time: { fontSize: 12.5, color: colors.muted },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.pink, marginTop: 6 },
  empty: { alignItems: 'center', padding: 24 },
  emptyText: { fontSize: 14.5, color: colors.muted, marginTop: 8 },
});
