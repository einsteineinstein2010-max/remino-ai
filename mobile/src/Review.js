import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from './api';
import { useApp } from './AppContext';
import { nextAlertText } from './notifications';
import { AlarmToggle, BOTTOM_SPACE, Banner, Button, DateField, Empty, Field, Screen, TopBar, parseDateInput, s } from './components';
import { isPayment, readAmount, rupeesExact } from './money';
import { categoryMeta, colors, fonts } from './theme';

// Convert an ISO string from the backend into the editable text shown in the review screen.
const toEditable = (iso) => (iso ? iso.replace('T', ' ').slice(0, 16) : '');

/** Candidates from the server -> editable rows. `patch` is merged into every row (e.g. product name). */
export function toRows(candidates, patch = () => ({})) {
  return candidates.map((c) => {
    const row = { ...c, ...patch(c) };
    return {
      ...row,
      include: !row.duplicate_of,          // probable duplicates start switched off
      dateText: toEditable(row.due_at),
      amountText: row.extra && Number(row.extra.amount) > 0 ? String(row.extra.amount) : '',
      amountRead: !!(row.extra && Number(row.extra.amount) > 0), // read from the photo/sentence, not typed
      confirmedByUser: !row.needs_review,  // flagged items need an explicit look
    };
  });
}

/** A blank row for typing a date by hand when the scan found nothing. */
export function blankRow(fields) {
  return { title: '', category: 'task', confidence: 1, needs_review: true, extra: {}, ...fields, include: true, dateText: '', amountText: '', confirmedByUser: true };
}

/**
 * "Check before saving": every scanned, typed or spoken item passes through here.
 * Nothing is saved until the person approves it.
 */
export default function Review({ title = 'Check before saving', subtitle, initial, warnings = [], mock, source = 'scan', header, blank, onCancel, onSaved }) {
  const { reload } = useApp();
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [alarm, setAlarm] = useState(false);

  const patch = (i, changes) => setRows((rs) => rs.map((row, idx) => (idx === i ? { ...row, ...changes } : row)));

  const save = async (skipAmount) => {
    const chosen = rows.filter((r) => r.include);
    // A bill with no amount: ask once, so the reminder can say how much to pay.
    const noAmount = chosen.find((r) => isPayment(r) && readAmount(r.amountText) === null);
    if (noAmount && skipAmount !== true) {
      return Alert.alert('How much to pay?', `Add the amount for "${noAmount.title || 'this bill'}" so the reminder can show it. You can also save without it.`, [
        { text: 'Add amount', style: 'cancel' },
        { text: 'Save without it', onPress: () => save(true) },
      ]);
    }
    if (chosen.length === 0) return Alert.alert('Nothing selected', 'Switch on at least one item to save.');
    const items = [];
    for (const r of chosen) {
      if (!r.title.trim()) return Alert.alert('Add a title', 'Every item needs a name.');
      const iso = parseDateInput(r.dateText);
      if (!iso) return Alert.alert('Check the date', `"${r.title}" needs a date like 2026-11-25 10:00.`);
      if (!r.confirmedByUser) {
        return Alert.alert('Please confirm', `"${r.title}" was unclear. Check the date, then switch on "I checked this".`);
      }
      const extra = { ...(r.extra || {}) };
      const amt = readAmount(r.amountText);
      if (amt !== null) extra.amount = amt; else delete extra.amount;
      if (alarm) extra.alarm = true;
      items.push({
        title: r.title.trim(), category: r.category, due_at: iso, source,
        confidence: r.confidence, label_type: r.label_type, extra,
      });
    }
    setBusy(true);
    try {
      const out = await api.confirm(items);
      await reload();
      const dup = out.skipped_duplicates.length ? `\n${out.skipped_duplicates.length} duplicate(s) skipped.` : '';
      Alert.alert('Saved', `${out.created.length} reminder(s) added. ${nextAlertText(out.created)}`.trim() + dup);
      onSaved && onSaved(out);
    } catch (e) {
      Alert.alert('Could not save', e.message);
    } finally {
      setBusy(false);
    }
  };

  const n = rows.filter((r) => r.include).length;

  return (
    <Screen>
      <TopBar title={title} onBack={onCancel} />
      <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
        <Text style={local.lead}>{subtitle || 'Nothing is saved until you approve it. Fix anything that looks wrong.'}</Text>
        {header || null}
        {mock ? <Banner text="Demo mode: these are sample results, not read from your photo." /> : null}
        {warnings.map((w) => <Banner key={w} text={w} />)}

        {rows.length === 0 ? (
          <View style={local.item}>
            <Empty
              icon="search-outline"
              title="No date found"
              text="Try a clearer photo in good light, or type the date yourself."
              action="Type the date"
              onAction={() => setRows([blankRow(blank || {})])}
            />
          </View>
        ) : null}

        {rows.map((row, i) => {
          const pct = Math.round((row.confidence || 0) * 100);
          const sure = pct >= 80;
          const meta = categoryMeta[row.category] || categoryMeta.other;
          return (
            <View key={i} style={[local.item, !row.include && { opacity: 0.55 }]}>
              <View style={local.itemTop}>
                <View style={local.catIcon}><Ionicons name={meta.icon} size={18} color={colors.pinkDeep} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={local.metaText}>{meta.label}</Text>
                  <View style={local.meterRow}>
                    <View style={local.meter}>
                      <View style={[local.meterFill, { width: `${Math.max(pct, 4)}%`, backgroundColor: sure ? colors.ok : colors.pink }]} />
                    </View>
                    <Text style={[local.meterText, { color: sure ? colors.ok : colors.pinkDeep }]}>{pct}% sure</Text>
                  </View>
                </View>
                <Switch
                  value={row.include}
                  onValueChange={(v) => patch(i, { include: v })}
                  trackColor={{ false: colors.lineStrong, true: colors.pink }}
                  thumbColor="#FFFFFF"
                />
              </View>

              {row.duplicate_of ? <Text style={local.flag}>Looks like a reminder you already have.</Text> : null}

              <Field label="Title" value={row.title} onChangeText={(t) => patch(i, { title: t })} placeholder="What is it?" />
              <DateField label="When" value={row.dateText} onChange={(t) => patch(i, { dateText: t })} quick={false} />
              {isPayment(row) ? <PayBox row={row} source={source} onChange={(t) => patch(i, { amountText: t, amountRead: false })} /> : null}

              {row.date_text ? <Text style={s.muted}>Printed: {row.date_text}</Text> : null}
              {row.label_type ? <Text style={s.muted}>The label says {row.label_type.replace('_', '-')}. Remino records this and never says whether food is safe.</Text> : null}
              {row.extra && row.extra.packed_date && row.extra.best_before_months ? (
                <Text style={s.muted}>Worked out as packed {row.extra.packed_date} plus {row.extra.best_before_months} months. Check it on the pack.</Text>
              ) : null}
              {row.category === 'warranty' ? <Text style={s.muted}>The warranty end is the purchase date plus the period. Check it against the invoice.</Text> : null}
              {row.source_snippet ? <Text style={[s.muted, { fontStyle: 'italic' }]}>Read from: "{row.source_snippet}"</Text> : null}

              {row.needs_review ? (
                <TouchableOpacity activeOpacity={0.8} onPress={() => patch(i, { confirmedByUser: !row.confirmedByUser })} style={local.checkRow}>
                  <Switch
                    value={row.confirmedByUser}
                    onValueChange={(v) => patch(i, { confirmedByUser: v })}
                    trackColor={{ false: colors.lineStrong, true: colors.ok }}
                    thumbColor="#FFFFFF"
                  />
                  <Text style={local.checkText}>I checked this</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })}

        {rows.length > 0 ? (
          <>
            <AlarmToggle value={alarm} onChange={setAlarm} style={{ marginTop: 4 }} />
            <Button title={busy ? 'Saving...' : `Save ${n} ${n === 1 ? 'reminder' : 'reminders'}`} onPress={() => save()} disabled={busy || n === 0} style={{ marginTop: 4 }} />
            <Button kind="ghost" title="Discard" onPress={onCancel} disabled={busy} />
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

/** "To pay ₹1,846": the amount read from the bill, big and easy to fix. */
function PayBox({ row, source, onChange }) {
  const has = readAmount(row.amountText) !== null;
  const late = row.extra && Number(row.extra.late_amount) > 0 ? Number(row.extra.late_amount) : 0;
  const hint = !has
    ? (source === 'scan' ? 'Remino could not read the amount. Type it from the bill.' : 'Type how much you need to pay.')
    : row.amountRead ? (source === 'scan' ? 'Read from your bill. Check it matches.' : 'Read from what you said. Check it.') : 'You will see this amount on the reminder and in the alert.';
  return (
    <View style={[local.pay, !has && local.payMissing]}>
      <View style={local.payHead}>
        <View style={[local.payIcon, !has && { backgroundColor: colors.amber }]}>
          <Ionicons name="cash-outline" size={18} color="#FFFFFF" />
        </View>
        <Text style={local.payLabel}>Amount to pay</Text>
      </View>
      <View style={local.payRow}>
        <Text style={local.payRupee}>₹</Text>
        <TextInput
          style={local.payInput}
          value={row.amountText}
          onChangeText={(t) => onChange(t.replace(/[^\d.]/g, '').slice(0, 10))}
          placeholder="0"
          placeholderTextColor={colors.faint}
          keyboardType="decimal-pad"
          accessibilityLabel="Amount to pay in rupees"
        />
      </View>
      {late ? <Text style={local.payLate}>After the due date: {rupeesExact(late)}. Pay on time to save {rupeesExact(Math.max(late - (readAmount(row.amountText) || 0), 0))}.</Text> : null}
      <Text style={[local.payHint, !has && { color: colors.amber }]}>{hint}</Text>
    </View>
  );
}

const local = StyleSheet.create({
  pay: { backgroundColor: colors.pinkSoft, borderRadius: 20, padding: 14, marginTop: 4, marginBottom: 10, borderWidth: 2, borderColor: colors.pinkSoft },
  payMissing: { backgroundColor: colors.amberSoft, borderColor: colors.amber },
  payHead: { flexDirection: 'row', alignItems: 'center' },
  payIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  payLabel: { fontSize: 14, fontWeight: '700', color: colors.ink },
  payRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  payRupee: { fontFamily: fonts.serif, fontSize: 36, fontWeight: '800', color: colors.ink, marginRight: 4 },
  payInput: { flex: 1, fontFamily: fonts.serif, fontSize: 36, fontWeight: '800', color: colors.ink, paddingVertical: 2 },
  payLate: { fontSize: 13.5, color: colors.inkSoft, marginTop: 4, lineHeight: 19 },
  payHint: { fontSize: 13, color: colors.muted, marginTop: 4, lineHeight: 18 },
  content: { paddingHorizontal: 20, paddingBottom: BOTTOM_SPACE },
  lead: { fontSize: 15, color: colors.muted, lineHeight: 21, marginBottom: 14, textAlign: 'center' },
  item: { backgroundColor: colors.surface, borderRadius: 24, padding: 16, marginBottom: 14 },
  itemTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  catIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  metaText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  meterRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  meter: { width: 90, height: 6, borderRadius: 3, backgroundColor: colors.tint, overflow: 'hidden' },
  meterFill: { height: 6, borderRadius: 3 },
  meterText: { fontSize: 13, fontWeight: '700', marginLeft: 10 },
  flag: { fontSize: 14, color: colors.amber, backgroundColor: colors.amberSoft, borderRadius: 10, padding: 8, marginBottom: 12, overflow: 'hidden' },
  checkRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10, backgroundColor: colors.tintQuiet, borderRadius: 14, paddingVertical: 6, paddingHorizontal: 8 },
  checkText: { marginLeft: 8, color: colors.ink, fontSize: 15, fontWeight: '600' },
});
