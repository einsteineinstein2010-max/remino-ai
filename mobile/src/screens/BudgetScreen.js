// Monthly Budget (My Life > Money): how much is left, where the money went, where to cut back.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { api } from '../api';
import { useApp } from '../AppContext';
import BudgetSetupSheet from '../BudgetSetupSheet';
import Ring from '../Ring';
import SpendSheet from '../SpendSheet';
import { BOTTOM_SPACE, Button, IconButton, Panel, PanelLink, Screen, SectionTitle, TopBar } from '../components';
import { monthKey, rupees, rupeesShort, spendCat, spendDay, statusTone } from '../money';
import { colors, fonts } from '../theme';

const SHOW = 8;
const TIP_ICON = {
  over: 'alert-circle', pace: 'speedometer', near: 'warning', rise: 'trending-up', small: 'cafe', subscriptions: 'repeat', biggest: 'pie-chart',
};

function shiftMonth(key, by) {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + by, 1));
}

export default function BudgetScreen({ onBack }) {
  const { budget, setBudget, loadBudget } = useApp();
  const current = monthKey(new Date());
  const [month, setMonth] = useState(current);
  const [other, setOther] = useState(null); // summary of an earlier month
  const [setup, setSetup] = useState(false);
  const [adding, setAdding] = useState(null); // { scan?, category? }
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState(null); // { tone, text }
  const [all, setAll] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    setAll(false);
    if (month === current) { setOther(null); return; }
    api.budget(month).then(setOther).catch((e) => Alert.alert('Could not load that month', e.message));
  }, [month, current]);

  const b = month === current ? budget : other;
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try { if (month === current) await loadBudget(); else setOther(await api.budget(month)); } finally { setRefreshing(false); }
  }, [month, current, loadBudget]);

  // ------------------------------------------------------------------ bill photo
  const readBill = async (asset, mime, name) => {
    setReading(true);
    try {
      const res = await api.scanBill(asset, mime, name);
      setAdding({ scan: res });
    } catch (e) {
      Alert.alert('Could not read the bill', `${e.message}\n\nYou can type it in instead.`);
    } finally {
      setReading(false);
    }
  };
  const camera = async () => {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) return Alert.alert('Camera permission is needed to scan bills.');
    const r = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (!r.canceled) readBill(r.assets[0].uri, r.assets[0].mimeType, 'bill.jpg');
  };
  const photo = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ quality: 0.7 });
    if (!r.canceled) readBill(r.assets[0].uri, r.assets[0].mimeType, r.assets[0].fileName || 'bill.jpg');
  };
  const pdf = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (!r.canceled) readBill(r.assets[0].uri, 'application/pdf', r.assets[0].name || 'bill.pdf');
  };
  const upload = () => Alert.alert('Upload a bill', 'A photo from your gallery, or a PDF such as an online order invoice.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'PDF', onPress: pdf },
    { text: 'Photo', onPress: photo },
  ]);

  const saved = (out) => {
    if (out.alerts && out.alerts.length) {
      const over = out.alerts.some((a) => a.level === 'over');
      setNotice({ tone: over ? 'over' : 'near', text: out.alerts.map((a) => a.text).join('\n') });
    } else {
      setNotice({ tone: 'ok', text: `Saved ${rupees(out.expense.amount)} for ${out.expense.title}.` });
    }
    if (out.expense.spent_on.slice(0, 7) !== current) setMonth(out.expense.spent_on.slice(0, 7));
  };

  const remove = (e) => Alert.alert('Delete this spending?', `${e.title}, ${rupees(e.amount)}`, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          const sum = await api.deleteExpense(e.id);
          if (sum.month === current) setBudget(sum); else setOther(sum);
        } catch (err) { Alert.alert('Could not delete', err.message); }
      },
    },
  ]);

  const tone = statusTone(b && b.status);
  const spentAll = b ? b.expenses : [];
  const shown = all ? spentAll : spentAll.slice(0, SHOW);

  return (
    <Screen>
      <TopBar title="Monthly Budget" onBack={onBack} right={<IconButton icon="options-outline" label="Budget settings" onPress={() => setSetup(true)} />} />
      <ScrollView contentContainerStyle={local.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.pink} />}>
        <View style={local.monthRow}>
          <TouchableOpacity onPress={() => setMonth(shiftMonth(month, -1))} style={local.monthBtn} accessibilityRole="button" accessibilityLabel="Previous month">
            <Ionicons name="chevron-back" size={20} color={colors.ink} />
          </TouchableOpacity>
          <Text style={local.month}>{b ? b.label : ' '}</Text>
          <TouchableOpacity onPress={() => setMonth(shiftMonth(month, 1))} disabled={month === current} style={[local.monthBtn, month === current && { opacity: 0.3 }]} accessibilityRole="button" accessibilityLabel="Next month">
            <Ionicons name="chevron-forward" size={20} color={colors.ink} />
          </TouchableOpacity>
        </View>

        {!b ? <ActivityIndicator color={colors.pink} style={{ marginTop: 40 }} /> : (
          <>
            {notice ? (
              <TouchableOpacity activeOpacity={0.9} onPress={() => setNotice(null)} style={[local.notice, { backgroundColor: statusTone(notice.tone).soft }]} accessibilityLabel={`${notice.text}. Tap to close`}>
                <Ionicons name={notice.tone === 'ok' ? 'checkmark-circle' : 'notifications'} size={20} color={statusTone(notice.tone).text} />
                <Text style={[local.noticeText, { color: notice.tone === 'ok' ? colors.ink : statusTone(notice.tone).text }]}>{notice.text}</Text>
                <Ionicons name="close" size={18} color={colors.muted} />
              </TouchableOpacity>
            ) : null}

            {/* --------------------------------------------------- the month at a glance */}
            <View style={local.card}>
              {b.monthly_limit ? (
                <>
                  <View style={local.top}>
                    <Ring value={b.status === 'over' ? 100 : b.pct} size={136} stroke={14} color={tone.bar}>
                      <Text style={[local.ringValue, b.status === 'over' && { color: colors.red }]} numberOfLines={1} adjustsFontSizeToFit>
                        {rupees(Math.abs(b.left))}
                      </Text>
                      <Text style={local.ringLabel}>{b.status === 'over' ? 'over' : 'left'}</Text>
                    </Ring>
                    <View style={local.stats}>
                      <Stat label="Budget" value={rupees(b.monthly_limit)} />
                      <Stat label="Spent" value={rupees(b.spent)} />
                      {b.is_current && b.per_day !== null && b.status !== 'over'
                        ? <Stat label="You can spend" value={`${rupees(b.per_day)} a day`} />
                        : <Stat label="Used" value={`${b.pct}%`} />}
                    </View>
                  </View>
                  <View style={[local.strip, { backgroundColor: tone.soft }]}>
                    <View style={[local.stripDot, { backgroundColor: tone.bar }]} />
                    <Text style={[local.stripText, { color: b.status === 'ok' ? colors.ink : tone.text }]}>
                      {b.status === 'over' ? `Over budget by ${rupees(-b.left)}`
                        : b.status === 'near' ? `Close to your limit: ${b.pct}% used`
                          : `On track: ${b.pct}% used`}
                      {b.is_current ? `, ${b.days_left} ${b.days_left === 1 ? 'day' : 'days'} left` : ''}
                    </Text>
                  </View>
                  {b.projected && b.is_current ? (
                    <Text style={local.pace}>At this pace: about {rupees(b.projected)} by the end of the month.</Text>
                  ) : null}
                </>
              ) : (
                <View style={{ alignItems: 'center' }}>
                  <View style={local.wallet}><Ionicons name="wallet" size={28} color={colors.pinkDeep} /></View>
                  <Text style={local.bigLabel}>Spent in {b.label.split(' ')[0]}</Text>
                  <Text style={local.big}>{rupees(b.spent)}</Text>
                  <Text style={local.lead}>Set a monthly budget. Remino warns you before you overspend and shows where to cut back.</Text>
                  <Button icon="wallet-outline" title="Set monthly budget" onPress={() => setSetup(true)} style={{ alignSelf: 'stretch' }} />
                </View>
              )}
            </View>

            {/* ---------------------------------------------------- add spending */}
            {b.is_current ? (
              <View style={local.actions}>
                <Action icon="camera" label="Scan a bill" primary onPress={camera} disabled={reading} />
                <Action icon="cloud-upload-outline" label="Upload" onPress={upload} disabled={reading} />
                <Action icon="create-outline" label="Type it" onPress={() => setAdding({})} disabled={reading} />
              </View>
            ) : null}
            {reading ? (
              <View style={local.reading}>
                <ActivityIndicator color={colors.pink} />
                <Text style={local.readingText}>Reading the bill. You check the amount before it is saved.</Text>
              </View>
            ) : null}

            {/* ------------------------------------------------------ where it went */}
            {b.spent > 0 ? (
              <>
                <SectionTitle>Where it went</SectionTitle>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={local.bleed} contentContainerStyle={{ paddingHorizontal: 20 }}>
                  {b.categories.filter((c) => c.spent > 0).map((c) => {
                    const m = spendCat(c.key);
                    return (
                      <View key={c.key} style={local.share} accessibilityLabel={`${m.label}: ${c.share}% of spending, ${rupees(c.spent)}`}>
                        <Ring value={c.share} size={68} stroke={7} color={m.color}>
                          <Text style={local.shareValue}>{c.share}%</Text>
                        </Ring>
                        <Text style={local.shareLabel} numberOfLines={1}>{m.label.split(' ')[0]}</Text>
                        <Text style={local.shareAmount}>{rupeesShort(c.spent)}</Text>
                      </View>
                    );
                  })}
                </ScrollView>
              </>
            ) : null}

            {/* ---------------------------------------------------- where to cut back */}
            {b.tips.length ? (
              <>
                <SectionTitle>Where to cut back</SectionTitle>
                {b.tips.map((t) => {
                  const warn = t.kind === 'over' || t.kind === 'pace';
                  const tint = warn ? colors.red : t.kind === 'near' ? colors.amber : colors.pinkDeep;
                  return (
                    <View key={`${t.kind}-${t.category || ''}`} style={[local.tip, warn && { borderColor: colors.red }]}>
                      <View style={[local.tipIcon, { backgroundColor: warn ? colors.redSoft : t.kind === 'near' ? colors.amberSoft : colors.pinkSoft }]}>
                        <Ionicons name={TIP_ICON[t.kind] || 'bulb'} size={18} color={tint} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={local.tipTitle}>{t.title}</Text>
                        <Text style={local.tipText}>{t.detail}</Text>
                        {t.save && t.kind !== 'over' && t.kind !== 'pace' ? <Text style={local.save}>Could save {rupees(t.save)}</Text> : null}
                      </View>
                    </View>
                  );
                })}
              </>
            ) : null}

            {/* --------------------------------------------------------- categories */}
            {b.categories.length ? (
              <>
                <SectionTitle action="Limits" onAction={() => setSetup(true)}>Categories</SectionTitle>
                <Panel inset={62}>
                  {b.categories.map((c) => <CategoryRow key={c.key} c={c} onAdd={b.is_current ? () => setAdding({ category: c.key }) : null} />)}
                </Panel>
              </>
            ) : null}

            {/* ----------------------------------------------------------- spending */}
            <SectionTitle count={spentAll.length || undefined}>Spending</SectionTitle>
            {spentAll.length ? (
              <Panel inset={62}>
                {shown.map((e) => {
                  const m = spendCat(e.category);
                  return (
                    <View key={e.id} style={local.spend}>
                      <View style={[local.spendIcon, { backgroundColor: m.color }]}><Ionicons name={m.icon} size={17} color="#FFFFFF" /></View>
                      <View style={{ flex: 1 }}>
                        <Text style={local.spendTitle} numberOfLines={1}>{e.title}</Text>
                        <Text style={local.spendMeta} numberOfLines={1}>{spendDay(e.spent_on)}, {m.label}{e.source === 'scan' ? ', scanned' : ''}</Text>
                      </View>
                      <Text style={local.spendAmount}>{rupees(e.amount)}</Text>
                      <TouchableOpacity onPress={() => remove(e)} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} style={{ marginLeft: 10 }} accessibilityRole="button" accessibilityLabel={`Delete ${e.title}`}>
                        <Ionicons name="trash-outline" size={19} color={colors.faint} />
                      </TouchableOpacity>
                    </View>
                  );
                })}
                {spentAll.length > SHOW ? <PanelLink text={all ? 'Show less' : `Show all ${spentAll.length}`} icon={all ? 'chevron-up' : 'chevron-down'} onPress={() => setAll(!all)} /> : null}
              </Panel>
            ) : (
              <View style={local.empty}>
                <Text style={local.emptyText}>{b.is_current ? 'Nothing spent yet this month. Scan a bill or type what you spent.' : 'No spending saved for this month.'}</Text>
              </View>
            )}
            {b.last_month_spent ? <Text style={local.foot}>Last month: {rupees(b.last_month_spent)} spent.</Text> : null}
          </>
        )}
      </ScrollView>

      <BudgetSetupSheet visible={setup} onClose={() => setSetup(false)} budget={budget} />
      <SpendSheet visible={!!adding} onClose={() => setAdding(null)} scan={adding && adding.scan} category={adding && adding.category} onSaved={saved} />
    </Screen>
  );
}

function Stat({ label, value }) {
  return (
    <View style={local.stat}>
      <Text style={local.statLabel}>{label}</Text>
      <Text style={local.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

function Action({ icon, label, onPress, primary, disabled }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.85} style={[local.action, primary && { backgroundColor: colors.pink }, disabled && { opacity: 0.5 }]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={22} color={primary ? '#FFFFFF' : colors.pinkDeep} />
      <Text style={[local.actionText, primary && { color: '#FFFFFF' }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function CategoryRow({ c, onAdd }) {
  const m = spendCat(c.key);
  const t = statusTone(c.status);
  const width = c.limit ? Math.min(100, c.pct) : c.share;
  return (
    <View style={local.cat}>
      <View style={[local.catIcon, { backgroundColor: m.color }]}><Ionicons name={m.icon} size={18} color="#FFFFFF" /></View>
      <View style={{ flex: 1 }}>
        <View style={local.catTop}>
          <Text style={local.catName} numberOfLines={1}>{m.label}</Text>
          <Text style={[local.catLeft, c.limit && { color: c.status === 'ok' ? colors.ink : t.text }]}>
            {c.limit ? (c.left < 0 ? `${rupees(-c.left)} over` : `${rupees(c.left)} left`) : rupees(c.spent)}
          </Text>
        </View>
        <View style={local.bar}><View style={[local.barFill, { width: `${Math.max(width, c.spent ? 3 : 0)}%`, backgroundColor: c.limit ? t.bar : m.color }]} /></View>
        <Text style={local.catSub}>
          {c.limit ? `${rupees(c.spent)} of ${rupees(c.limit)}` : 'No limit set'}
          {c.count ? `, ${c.count} ${c.count === 1 ? 'spend' : 'spends'}` : ''}
        </Text>
      </View>
      {onAdd ? (
        <TouchableOpacity onPress={onAdd} style={local.catAdd} accessibilityRole="button" accessibilityLabel={`Add ${m.label} spending`}>
          <Ionicons name="add" size={20} color={colors.pinkDeep} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const local = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: BOTTOM_SPACE },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  monthBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  month: { fontFamily: fonts.serif, fontSize: 18, fontWeight: '800', color: colors.ink },
  notice: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: 18, padding: 14, marginBottom: 12 },
  noticeText: { flex: 1, fontSize: 14.5, fontWeight: '700', lineHeight: 20, marginHorizontal: 10 },
  card: { backgroundColor: colors.surface, borderRadius: 28, padding: 18 },
  top: { flexDirection: 'row', alignItems: 'center' },
  ringValue: { fontSize: 22, fontWeight: '800', color: colors.ink, letterSpacing: -0.5, maxWidth: 104 },
  ringLabel: { fontSize: 13, fontWeight: '700', color: colors.muted, marginTop: 1 },
  stats: { flex: 1, marginLeft: 18 },
  stat: { marginBottom: 10 },
  statLabel: { fontSize: 12.5, fontWeight: '700', color: colors.muted },
  statValue: { fontSize: 17, fontWeight: '800', color: colors.ink, marginTop: 1 },
  strip: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12, marginTop: 14 },
  stripDot: { width: 10, height: 10, borderRadius: 5, marginRight: 10 },
  stripText: { flex: 1, fontSize: 14.5, fontWeight: '700' },
  pace: { fontSize: 13, color: colors.muted, marginTop: 10, textAlign: 'center' },
  wallet: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  bigLabel: { fontSize: 13.5, fontWeight: '700', color: colors.muted },
  big: { fontSize: 34, fontWeight: '800', color: colors.ink, letterSpacing: -1, marginVertical: 2 },
  lead: { fontSize: 14.5, color: colors.inkSoft, textAlign: 'center', lineHeight: 20, marginVertical: 10 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  action: { width: '31.8%', backgroundColor: colors.surface, borderRadius: 20, paddingVertical: 14, alignItems: 'center' },
  actionText: { fontSize: 13.5, fontWeight: '800', color: colors.ink, marginTop: 6 },
  reading: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 18, padding: 14, marginTop: 10 },
  readingText: { flex: 1, marginLeft: 12, fontSize: 14, color: colors.inkSoft, lineHeight: 20 },
  bleed: { marginHorizontal: -20 },
  share: { width: 84, alignItems: 'center', marginRight: 6 },
  shareValue: { fontSize: 15, fontWeight: '800', color: colors.ink },
  shareLabel: { fontSize: 12.5, fontWeight: '700', color: colors.inkSoft, marginTop: 6 },
  shareAmount: { fontSize: 12, color: colors.muted },
  tip: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 20, padding: 14, marginBottom: 8, borderWidth: 1.5, borderColor: colors.surface },
  tipIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  tipTitle: { fontSize: 15, fontWeight: '800', color: colors.ink, lineHeight: 20 },
  tipText: { fontSize: 14, color: colors.inkSoft, marginTop: 3, lineHeight: 20 },
  save: { fontSize: 13, fontWeight: '800', color: colors.ok, marginTop: 6 },
  cat: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14 },
  catIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  catTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  catName: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.ink, marginRight: 8 },
  catLeft: { fontSize: 14.5, fontWeight: '800', color: colors.inkSoft },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.tint, marginTop: 7, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  catSub: { fontSize: 12.5, color: colors.muted, marginTop: 5 },
  catAdd: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  spend: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14 },
  spendIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  spendTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  spendMeta: { fontSize: 12.5, color: colors.muted, marginTop: 2 },
  spendAmount: { fontSize: 15, fontWeight: '800', color: colors.ink, marginLeft: 8 },
  empty: { backgroundColor: colors.surface, borderRadius: 20, padding: 16 },
  emptyText: { fontSize: 14.5, color: colors.muted, lineHeight: 20, textAlign: 'center' },
  foot: { fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: 12 },
});
