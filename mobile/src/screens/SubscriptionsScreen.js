import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { api } from '../api';
import { useApp } from '../AppContext';
import { AlarmToggle, BOTTOM_SPACE, Button, DateField, Empty, Field, Panel, Pill, Screen, SectionTitle, Sheet, TopBar, dayDiff, parseDateInput, s } from '../components';
import { cardTones, colors } from '../theme';

// Popular services for a quick start. Names only: you type the price, since prices change.
const PRESETS = [
  ['Netflix', 'streaming', '#E50914'], ['Prime Video', 'streaming', '#00A8E1'], ['Disney+ Hotstar', 'streaming', '#1F80E0'],
  ['JioCinema', 'streaming', '#D6197A'], ['Spotify', 'streaming', '#1DB954'], ['YouTube Premium', 'streaming', '#FF0033'],
  ['ChatGPT Plus', 'software', '#10A37F'], ['Google One', 'software', '#4285F4'], ['Microsoft 365', 'software', '#D83B01'],
  ['Canva Pro', 'software', '#7D2AE8'], ['Mobile plan', 'mobile', '#0A84FF'], ['Gym membership', 'membership', '#F59E0B'],
];
const KINDS = [['streaming', 'Streaming', 'play-circle'], ['software', 'Software', 'laptop'], ['membership', 'Membership', 'id-card'], ['mobile', 'Mobile plan', 'phone-portrait'], ['other', 'Other', 'card']];
const CYCLES = [['weekly', 'Weekly', 'week'], ['monthly', 'Monthly', 'month'], ['quarterly', 'Every 3 months', '3 months'], ['yearly', 'Yearly', 'year']];
const LEADS = [[1440, '1 day before'], [3 * 1440, '3 days before'], [7 * 1440, '1 week before']];
const PER_MONTH = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, half_yearly: 1 / 6, yearly: 1 / 12 };

const rupees = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const colorFor = (r) => (PRESETS.find((p) => r.title.toLowerCase().startsWith(p[0].toLowerCase())) || [])[2] || cardTones[r.title.length % cardTones.length].bg;
const per = (c) => (CYCLES.find((x) => x[0] === c) || CYCLES[1])[2];

function whenText(r) {
  const n = dayDiff(r.due_at);
  const day = new Date(r.due_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  if (n < 0) return { day, rel: `${-n} ${-n === 1 ? 'day' : 'days'} ago`, tone: colors.red };
  if (n === 0) return { day, rel: 'Today', tone: colors.red };
  if (n === 1) return { day, rel: 'Tomorrow', tone: colors.pinkDeep };
  return { day, rel: `in ${n} days`, tone: n <= 7 ? colors.pinkDeep : colors.muted };
}

function Logo({ r, size = 44 }) {
  return (
    <View style={[st.logo, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: colorFor(r) }]}>
      <Text style={[st.logoText, { fontSize: size * 0.42 }]}>{r.title.trim().slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

function Row({ r, onPress }) {
  const ex = r.extra || {};
  const w = whenText(r);
  return (
    <TouchableOpacity onPress={() => onPress(r)} style={st.row} activeOpacity={0.85} accessibilityRole="button"
      accessibilityLabel={`${r.title}, ${ex.trial ? 'free trial ends' : 'renews'} ${w.day}, ${w.rel}`}>
      <Logo r={r} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={st.rowTitle} numberOfLines={1}>{r.title}</Text>
        <Text style={st.rowSub} numberOfLines={1}>
          {ex.trial ? `Free trial${ex.amount ? `, then ${rupees(ex.amount)} / ${per(ex.cycle)}` : ''}` : ex.amount ? `${rupees(ex.amount)} / ${per(ex.cycle)}` : `Every ${per(ex.cycle)}`}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={st.rowDay}>{ex.trial ? 'Ends ' : ''}{w.day}</Text>
        <Text style={[st.rowRel, { color: w.tone }]}>{w.rel}</Text>
      </View>
    </TouchableOpacity>
  );
}

/** Add a subscription or a free trial. */
function AddSheet({ visible, onClose, onSaved }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState('streaming');
  const [trial, setTrial] = useState(false);
  const [amount, setAmount] = useState('');
  const [cycle, setCycle] = useState('monthly');
  const [when, setWhen] = useState('');
  const [leads, setLeads] = useState([3 * 1440, 1440]);
  const [alarm, setAlarm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (visible) { setAlarm(false); setName(''); setKind('streaming'); setTrial(false); setAmount(''); setCycle('monthly'); setWhen(''); setLeads([3 * 1440, 1440]); } }, [visible]);

  const save = async () => {
    const iso = parseDateInput(when);
    if (!name.trim()) return Alert.alert('Name it', 'Pick a service above or type its name.');
    if (!iso) return Alert.alert(trial ? 'When does the trial end?' : 'When does it renew?', 'Tap the date box to pick a day.');
    setBusy(true);
    try {
      const amt = Number(amount);
      await api.createReminder({
        title: name.trim(), category: 'subscription', due_at: iso, source: 'manual',
        reminder_offsets_min: [...leads].sort((a, b) => b - a),
        extra: { cycle, kind, trial, day: new Date(iso).getDate(), ...(amt > 0 ? { amount: amt } : {}), ...(alarm ? { alarm: true } : {}) },
      });
      onSaved();
    } catch (e) {
      Alert.alert('Could not save', e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Track a subscription">
      <Text style={s.fieldLabel}>Popular</Text>
      <View style={st.presets}>
        {PRESETS.map(([n, k, c]) => (
          <TouchableOpacity key={n} onPress={() => { setName(n); setKind(k); }} style={[st.preset, name === n && { borderColor: c, backgroundColor: colors.surface }]} accessibilityRole="button" accessibilityState={{ selected: name === n }}>
            <View style={[st.presetDot, { backgroundColor: c }]}><Text style={st.presetLetter}>{n.slice(0, 1)}</Text></View>
            <Text style={st.presetText} numberOfLines={1}>{n}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Field label="Name" value={name} onChangeText={setName} placeholder="Netflix, college Wi-Fi, newspaper..." />
      <Text style={s.fieldLabel}>Type</Text>
      <View style={s.quickRow}>{KINDS.map(([k, l, icon]) => <Pill key={k} small icon={icon} label={l} active={kind === k} onPress={() => setKind(k)} />)}</View>

      <TouchableOpacity activeOpacity={0.85} onPress={() => setTrial(!trial)} style={st.trialRow}>
        <View style={{ flex: 1 }}>
          <Text style={st.trialTitle}>This is a free trial</Text>
          <Text style={st.trialHint}>Remino reminds you before it ends, so you can cancel before you are charged.</Text>
        </View>
        <Switch value={trial} onValueChange={setTrial} trackColor={{ false: colors.lineStrong, true: colors.pink }} thumbColor="#FFFFFF" />
      </TouchableOpacity>

      <Field label={trial ? 'Price after the trial (₹, optional)' : 'Price (₹, optional)'} value={amount} onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, ''))} placeholder="199" keyboardType="decimal-pad" />
      <Text style={s.fieldLabel}>Billed</Text>
      <View style={s.quickRow}>{CYCLES.map(([k, l]) => <Pill key={k} small label={l} active={cycle === k} onPress={() => setCycle(k)} />)}</View>
      <DateField label={trial ? 'Trial ends on' : 'Next renewal'} value={when} onChange={setWhen} time="10:00" />
      <Text style={s.fieldLabel}>Remind me</Text>
      <View style={s.quickRow}>
        {LEADS.map(([m, l]) => (
          <Pill key={m} small label={l} active={leads.includes(m)} onPress={() => setLeads(leads.includes(m) ? leads.filter((x) => x !== m) : [...leads, m])} />
        ))}
      </View>
      <AlarmToggle value={alarm} onChange={setAlarm} />
      <Button icon="checkmark" title={busy ? 'Saving...' : trial ? 'Track this trial' : 'Track this subscription'} onPress={save} disabled={busy} />
    </Sheet>
  );
}

/** Subscription & Free Trial Tracker: what you pay, what renews soon, and trials about to end. */
export default function SubscriptionsScreen({ onBack }) {
  const { reminders, reload } = useApp();
  const [sum, setSum] = useState(null);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadSum = useCallback(() => { api.subSummary().then(setSum).catch(() => {}); }, []);
  useEffect(() => { loadSum(); }, [loadSum, reminders]);

  const subsAll = reminders.filter((r) => r.category === 'subscription');
  const active = subsAll.filter((r) => r.status === 'pending' && r.due_at).sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
  const soonIds = new Set((sum && sum.due_this_week) || []);
  const soon = active.filter((r) => soonIds.has(r.id) || dayDiff(r.due_at) <= 7);
  const trials = active.filter((r) => (r.extra || {}).trial && !soon.includes(r));
  const paid = active.filter((r) => !(r.extra || {}).trial && !soon.includes(r));
  const cancelled = subsAll.filter((r) => r.status === 'done' && (r.extra || {}).cancelled_on);
  const saved = cancelled.reduce((t, r) => t + Number((r.extra || {}).amount || 0) * (PER_MONTH[(r.extra || {}).cycle] || 1), 0);

  const act = async (r, action) => {
    setBusy(true);
    try {
      const out = await api.subAction(r.id, action);
      setPicked(null);
      await reload();
      loadSum();
      const next = out.due_at ? new Date(out.due_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' }) : '';
      if (action === 'renewed') Alert.alert(`Keeping ${r.title}`, `Remino will ask again before the next renewal on ${next}.`);
      if (action === 'keep') Alert.alert(`Keeping ${r.title}`, `The first payment is when the trial ends. Remino will ask again before the renewal on ${next}.`);
      if (action === 'cancel') Alert.alert('Marked as cancelled', `No more reminders for ${r.title}. Make sure it is cancelled in the app or website too.`);
    } catch (e) {
      Alert.alert('Could not update', e.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = (r) => Alert.alert('Delete this subscription?', r.title, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.deleteReminder(r.id); setPicked(null); reload(); } catch (e) { Alert.alert('Error', e.message); } } },
  ]);

  const tone = cardTones[0];
  const pex = picked ? picked.extra || {} : {};

  return (
    <Screen>
      <TopBar title="Subscriptions & trials" onBack={onBack} />
      <ScrollView contentContainerStyle={st.content}>
        {/* ------------------------------------------------- totals */}
        <View style={st.total}>
          <LinearGradient colors={[tone.bg, tone.bg2 || tone.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <View>
          <Text style={st.totalLabel}>You pay about</Text>
          <Text style={st.totalBig}>{sum ? rupees(sum.monthly_total) : '₹0'}<Text style={st.totalPer}> / month</Text></Text>
          <Text style={st.totalYear}>{sum ? `${rupees(sum.yearly_total)} a year` : ' '}</Text>
          <View style={st.totalChips}>
            <View style={st.totalChip}><Text style={st.totalChipText}>{sum ? sum.active : 0} active</Text></View>
            <View style={st.totalChip}><Text style={st.totalChipText}>{sum ? sum.trials : 0} free {sum && sum.trials === 1 ? 'trial' : 'trials'}</Text></View>
            {sum && sum.trials_after ? <View style={st.totalChip}><Text style={st.totalChipText}>+{rupees(sum.trials_after)}/month if trials are kept</Text></View> : null}
          </View>
          </View>
        </View>

        <Button icon="add" title="Track a subscription or free trial" onPress={() => setAdding(true)} style={{ marginTop: 14 }} />

        {soon.length ? (
          <>
            <SectionTitle count={soon.length}>Renewing or ending this week</SectionTitle>
            {soon.map((r) => {
              const ex = r.extra || {};
              const w = whenText(r);
              return (
                <View key={r.id} style={st.soon}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Logo r={r} size={40} />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={st.rowTitle}>{r.title}</Text>
                      <Text style={[st.soonWhen, { color: w.tone }]}>{ex.trial ? 'Free trial ends' : 'Renews'} {w.rel.toLowerCase()} ({w.day}){ex.amount ? ` · ${rupees(ex.amount)}` : ''}</Text>
                    </View>
                  </View>
                  <Text style={st.soonAsk}>{ex.trial ? 'Do you want to keep it after the trial?' : 'Still using it?'}</Text>
                  <View style={st.soonBtns}>
                    {ex.trial ? (
                      <>
                        <TouchableOpacity style={[st.btn, st.btnKeep]} onPress={() => act(r, 'keep')} disabled={busy} accessibilityRole="button"><Text style={st.btnKeepText}>Keep it</Text></TouchableOpacity>
                        <TouchableOpacity style={[st.btn, st.btnStop]} onPress={() => act(r, 'cancel')} disabled={busy} accessibilityRole="button"><Text style={st.btnStopText}>I cancelled the trial</Text></TouchableOpacity>
                      </>
                    ) : (
                      <>
                        <TouchableOpacity style={[st.btn, st.btnKeep]} onPress={() => act(r, 'renewed')} disabled={busy} accessibilityRole="button"><Text style={st.btnKeepText}>Keep it</Text></TouchableOpacity>
                        <TouchableOpacity style={[st.btn, st.btnStop]} onPress={() => act(r, 'cancel')} disabled={busy} accessibilityRole="button"><Text style={st.btnStopText}>I cancelled it</Text></TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>
              );
            })}
          </>
        ) : null}

        {trials.length ? (
          <>
            <SectionTitle count={trials.length}>Free trials</SectionTitle>
            <Panel>{trials.map((r) => <Row key={r.id} r={r} onPress={setPicked} />)}</Panel>
          </>
        ) : null}

        <SectionTitle count={paid.length || undefined}>Subscriptions</SectionTitle>
        {paid.length ? (
          <Panel>{paid.map((r) => <Row key={r.id} r={r} onPress={setPicked} />)}</Panel>
        ) : soon.length || trials.length ? null : (
          <Panel><Empty icon="card-outline" title="Nothing tracked yet" text="Add Netflix, Spotify, your mobile plan or a free trial. Remino reminds you before each renewal." /></Panel>
        )}

        {cancelled.length ? (
          <>
            <SectionTitle count={cancelled.length}>Cancelled</SectionTitle>
            {saved ? <Text style={st.saved}>Cancelling these saves you about {rupees(saved)} a month.</Text> : null}
            <Panel>
              {cancelled.slice(0, 10).map((r) => (
                <View key={r.id} style={[st.row, { opacity: 0.6 }]}>
                  <Logo r={r} size={36} />
                  <Text style={[st.rowTitle, { flex: 1, marginLeft: 12, textDecorationLine: 'line-through' }]} numberOfLines={1}>{r.title}</Text>
                  <Text style={st.rowRel}>Cancelled {new Date(`${(r.extra || {}).cancelled_on}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</Text>
                </View>
              ))}
            </Panel>
          </>
        ) : null}
      </ScrollView>

      <AddSheet visible={adding} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); loadSum(); }} />

      <Sheet visible={!!picked} onClose={() => setPicked(null)} title={picked ? picked.title : ''}>
        {picked ? (
          <>
            <Text style={st.pickInfo}>
              {pex.trial ? 'Free trial ends' : 'Renews'} on {new Date(picked.due_at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
              {pex.amount ? `. ${rupees(pex.amount)} / ${per(pex.cycle)}` : ''}.
            </Text>
            {pex.trial ? (
              <Button icon="checkmark-circle-outline" title="Keep it after the trial" onPress={() => act(picked, 'keep')} disabled={busy} />
            ) : (
              <Button icon="refresh" title="Keep it: ask me before the next renewal" onPress={() => act(picked, 'renewed')} disabled={busy} />
            )}
            <Button kind="secondary" icon="close-circle-outline" title={pex.trial ? 'I cancelled the trial' : 'I cancelled it'} onPress={() => act(picked, 'cancel')} disabled={busy} />
            <Button kind="danger" icon="trash-outline" title="Delete" onPress={() => remove(picked)} />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const st = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: BOTTOM_SPACE },
  total: { borderRadius: 26, padding: 20, overflow: 'hidden', marginTop: 6 },
  totalLabel: { fontSize: 14, fontWeight: '700', color: 'rgba(255,255,255,0.85)' },
  totalBig: { fontSize: 40, fontWeight: '800', color: '#FFFFFF', letterSpacing: -1, marginTop: 2 },
  totalPer: { fontSize: 17, fontWeight: '700', color: 'rgba(255,255,255,0.85)', letterSpacing: 0 },
  totalYear: { fontSize: 14, color: 'rgba(255,255,255,0.85)', marginTop: 2 },
  totalChips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12 },
  totalChip: { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, marginBottom: 6 },
  totalChipText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  logo: { alignItems: 'center', justifyContent: 'center' },
  logoText: { color: '#FFFFFF', fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14 },
  rowTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  rowSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  rowDay: { fontSize: 14, fontWeight: '700', color: colors.ink },
  rowRel: { fontSize: 12, fontWeight: '700', color: colors.muted, marginTop: 2 },
  soon: { backgroundColor: colors.surface, borderRadius: 22, padding: 14, marginBottom: 10, borderWidth: 2, borderColor: colors.mark },
  soonWhen: { fontSize: 13, fontWeight: '700', marginTop: 2 },
  soonAsk: { fontSize: 14, color: colors.inkSoft, marginTop: 10 },
  soonBtns: { flexDirection: 'row', marginTop: 10 },
  btn: { flex: 1, borderRadius: 999, paddingVertical: 11, alignItems: 'center' },
  btnKeep: { backgroundColor: colors.pink, marginRight: 8 },
  btnKeepText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  btnStop: { backgroundColor: colors.tint },
  btnStopText: { color: colors.ink, fontWeight: '800', fontSize: 14 },
  saved: { fontSize: 14, fontWeight: '700', color: colors.ok, marginBottom: 8 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  preset: { marginRight: 8, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.tintQuiet, borderRadius: 14, padding: 7, marginBottom: 8, borderWidth: 2, borderColor: 'transparent' },
  presetDot: { width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center', marginRight: 6 },
  presetLetter: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  presetText: { fontSize: 13, fontWeight: '700', color: colors.ink, marginRight: 4 },
  trialRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.pinkSoft, borderRadius: 16, padding: 12, marginTop: 4, marginBottom: 12 },
  trialTitle: { fontSize: 15, fontWeight: '800', color: colors.ink },
  trialHint: { fontSize: 12, color: colors.inkSoft, marginTop: 2, lineHeight: 16 },
  pickInfo: { fontSize: 15, color: colors.inkSoft, lineHeight: 21, marginBottom: 12 },
});
