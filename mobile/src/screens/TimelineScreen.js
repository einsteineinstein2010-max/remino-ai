import React, { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api';
import { useApp } from '../AppContext';
import { ActionSheet, BOTTOM_SPACE, Empty, Header, IconButton, MonthCalendar, Panel, Pill, ReminderCard, Screen, SectionTitle, Segmented, Sheet, dayKey, s } from '../components';
import { OFF_TIMELINE, colors } from '../theme';

// The list is already split into Overdue, Today, Next 7 days and Later, so two views are enough.
const STATUS = [['open', 'To do'], ['done', 'Done']];
const TYPES = [
  ['all', 'Everything', null],
  ['tasks', 'Tasks', ['task', 'event', 'other', 'travel']],
  ['money', 'Bills', ['bill', 'subscription']],
  ['study', 'Exams', ['exam', 'assignment']],
  ['health', 'Appointments', ['appointment', 'health']],
  ['food', 'Food', ['food_expiry']],
  ['cover', 'Warranty & papers', ['warranty', 'return', 'renewal', 'document', 'vehicle']],
];

const DAY = 86400000;

// Group reminders by how soon they matter, soonest first (most recent first for Completed).
function group(items) {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const b = { overdue: [], today: [], week: [], later: [], none: [], done: [] };
  for (const r of items) {
    if (r.status === 'done') { b.done.push(r); continue; }
    if (!r.due_at) { b.none.push(r); continue; }
    const t = new Date(r.due_at).getTime();
    if (t < startToday) b.overdue.push(r);
    else if (t < startToday + DAY) b.today.push(r);
    else if (t < startToday + 8 * DAY) b.week.push(r);
    else b.later.push(r);
  }
  const soon = (x, y) => new Date(x.due_at) - new Date(y.due_at);
  ['overdue', 'today', 'week', 'later'].forEach((k) => b[k].sort(soon));
  b.done.sort((x, y) => new Date(y.due_at || 0) - new Date(x.due_at || 0));
  return [
    { key: 'overdue', title: 'Overdue', tone: colors.red, data: b.overdue },
    { key: 'today', title: 'Today', tone: colors.pinkDeep, data: b.today },
    { key: 'week', title: 'Next 7 days', data: b.week },
    { key: 'later', title: 'Later', data: b.later },
    { key: 'none', title: 'At a place or no date', data: b.none },
    { key: 'done', title: 'Completed', data: b.done.slice(0, 30) },
  ].filter((sec) => sec.data.length > 0);
}

export default function TimelineScreen({ navigation }) {
  const { reminders, reload, loading } = useApp();
  const [status, setStatus] = useState('open');
  const [type, setType] = useState('all');
  const [query, setQuery] = useState('');
  const [calOpen, setCalOpen] = useState(false);
  const [day, setDay] = useState(dayKey(new Date()));

  const cats = TYPES.find((t) => t[0] === type)[2];
  const items = reminders
    .filter((r) => r.status !== 'dismissed' && !OFF_TIMELINE.includes(r.category))
    .filter((r) => !cats || cats.includes(r.category))
    .filter((r) => (status === 'done' ? r.status === 'done' : r.status !== 'done'))
    .filter((r) => !query.trim() || `${r.title} ${(r.extra && r.extra.note) || ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  const sections = group(items);
  const open = reminders.filter((r) => r.status === 'pending' && !OFF_TIMELINE.includes(r.category)).length;

  // Calendar: every open dated reminder marks its day with a yellow circle.
  const open_ = reminders.filter((r) => r.status === 'pending' && r.due_at && !OFF_TIMELINE.includes(r.category));
  const marked = new Set(open_.map((r) => dayKey(new Date(r.due_at))));
  const onDay = open_.filter((r) => dayKey(new Date(r.due_at)) === day).sort((a, b) => new Date(a.due_at) - new Date(b.due_at));

  const done = async (r) => { await api.updateReminder(r.id, { status: 'done' }); reload(); };
  const undo = async (r) => { await api.updateReminder(r.id, { status: 'pending' }); reload(); };

  const [menuFor, setMenuFor] = useState(null); // reminder whose menu is open
  const actions = (r) => setMenuFor(r);
  const menu = menuFor ? [
    menuFor.status === 'done'
      ? { icon: 'arrow-undo', label: 'Mark as not done', hint: 'Move it back to your To do list', onPress: () => undo(menuFor).catch((e) => Alert.alert('Error', e.message)) }
      : { icon: 'checkmark', label: 'Mark as done', hint: 'Move it to Done', onPress: () => done(menuFor).catch((e) => Alert.alert('Error', e.message)) },
    { icon: 'trash', label: 'Delete', hint: 'Remove it for good', danger: true, onPress: async () => {
      try { await api.deleteReminder(menuFor.id); reload(); } catch (e) { Alert.alert('Could not delete', e.message); }
    } },
  ] : [];

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={local.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={colors.pink} />}
      >
        <Header
          title="Timeline"
          subtitle={open === 0 ? 'Nothing to do.' : `${open} to do, soonest first.`}
          right={
            <View style={{ flexDirection: 'row' }}>
              <IconButton icon="calendar-outline" label="Calendar" onPress={() => setCalOpen(true)} style={{ marginRight: 10 }} />
              <IconButton icon="add" dark label="Add a reminder" onPress={() => navigation.navigate('Create', { mode: 'form' })} />
            </View>
          }
        />

        <View style={local.search}>
          <Ionicons name="search" size={19} color={colors.muted} />
          <TextInput value={query} onChangeText={setQuery} placeholder="Search reminders, bills, exams..." placeholderTextColor={colors.faint}
            style={local.searchInput} returnKeyType="search" accessibilityLabel="Search the Timeline" />
          {query ? (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={19} color={colors.faint} />
            </TouchableOpacity>
          ) : null}
        </View>

        <Segmented items={STATUS} value={status} onChange={setStatus} style={{ marginHorizontal: 20, marginBottom: 12 }} />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20 }} keyboardShouldPersistTaps="handled">
          {TYPES.map(([key, label]) => <Pill key={key} small label={label} active={type === key} onPress={() => setType(key)} />)}
        </ScrollView>

        <View style={local.body}>
          {sections.length === 0 ? (
            <Panel style={{ marginTop: 12 }}>
              <Empty icon="calendar-outline" title="Nothing here" text="Scan a timetable, bill or label, or add a reminder." action="Create" onAction={() => navigation.navigate('Create')} />
            </Panel>
          ) : (
            sections.map((sec) => (
              <View key={sec.key}>
                <SectionTitle count={sec.data.length} tone={sec.tone}>{sec.title}</SectionTitle>
                <Panel>
                  {sec.data.map((r) => (
                    <TouchableOpacity key={r.id} activeOpacity={0.85} onLongPress={() => actions(r)} delayLongPress={400}>
                      <ReminderCard r={r} onDone={done} />
                    </TouchableOpacity>
                  ))}
                </Panel>
              </View>
            ))
          )}
          {sections.length > 0 && status === 'done' ? <Text style={[s.muted, local.hint]}>Press and hold an item to mark it as not done or delete it.</Text> : null}
        </View>
      </ScrollView>

      <Sheet visible={calOpen} onClose={() => setCalOpen(false)} title="Calendar">
        <MonthCalendar marked={marked} selected={day} onSelect={setDay} mark="circle" />
        <View style={local.legend}>
          <View style={local.legendDot} />
          <Text style={s.muted}>Days with something coming up</Text>
        </View>
        <SectionTitle count={onDay.length || undefined}>
          {new Date(day + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
        </SectionTitle>
        {onDay.length ? (
          <Panel>{onDay.map((r) => <ReminderCard key={r.id} r={r} onDone={done} />)}</Panel>
        ) : (
          <Panel><Empty icon="calendar-clear-outline" text="Nothing on this day." /></Panel>
        )}
      </Sheet>
      <ActionSheet visible={!!menuFor} title={menuFor ? menuFor.title : ''} subtitle={menuFor && menuFor.status === 'done' ? 'Done' : 'To do'}
        actions={menu} onClose={() => setMenuFor(null)} />
    </Screen>
  );
}

const local = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, marginBottom: 12, backgroundColor: colors.surface, borderRadius: 999, paddingHorizontal: 16, height: 50, borderWidth: 1, borderColor: colors.line },
  searchInput: { flex: 1, fontSize: 15.5, color: colors.ink, marginLeft: 10, paddingVertical: 0 },
  content: { paddingBottom: BOTTOM_SPACE },
  body: { paddingHorizontal: 20 },
  hint: { textAlign: 'center', marginTop: 20 },
  legend: { flexDirection: 'row', alignItems: 'center', marginTop: 10, paddingHorizontal: 6 },
  legendDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.mark, marginRight: 8 },
});
