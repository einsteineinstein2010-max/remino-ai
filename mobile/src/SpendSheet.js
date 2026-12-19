import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from './AppContext';
import { Banner, Button, DateTimeSheet, Field, Pill, Sheet, s } from './components';
import { SPEND_CATS, isoDay, spendCat, spendDay } from './money';
import { colors } from './theme';

const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDay(d); };

/**
 * Add spending by hand, or check what was read from a photo of a bill before saving it.
 * scan: { title, amount, spent_on, category, items, warnings, mock } from api.scanBill.
 */
export default function SpendSheet({ visible, onClose, scan, category: preset, onSaved }) {
  const { addSpending } = useApp();
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('food');
  const [day, setDay] = useState(daysAgo(0));
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setAmount(scan && scan.amount ? String(Math.round(scan.amount * 100) / 100) : '');
    setTitle((scan && scan.title) || '');
    setCategory((scan && scan.category) || preset || 'food');
    setDay((scan && scan.spent_on) || daysAgo(0));
    setBusy(false);
  }, [visible, scan, preset]);

  const save = async () => {
    const n = Number(String(amount).replace(/[₹,\s]/g, ''));
    if (!n || n <= 0) return Alert.alert('Add the amount', 'Type how much was spent, in rupees.');
    setBusy(true);
    try {
      const out = await addSpending({
        title: title.trim() || spendCat(category).label, amount: n, category, spent_on: day, source: scan ? 'scan' : 'manual',
      });
      onSaved && onSaved(out);
      onClose();
    } catch (e) {
      Alert.alert('Could not save', e.message);
    } finally {
      setBusy(false);
    }
  };

  const [y, mo, d] = day.split('-').map(Number);
  const quick = [['Today', daysAgo(0)], ['Yesterday', daysAgo(1)]];
  const other = !quick.some(([, v]) => v === day);

  return (
    <Sheet visible={visible} onClose={onClose} title={scan ? 'Check the bill' : 'Add spending'}>
      {scan && scan.mock ? <Banner tone="info" text="Demo mode: these are sample numbers, not read from your photo." /> : null}
      {scan && scan.warnings && scan.warnings.length && !scan.mock ? <Banner tone="info" text={scan.warnings.join(' ')} /> : null}
      {scan && scan.items && scan.items.length ? (
        <Text style={local.items} numberOfLines={2}>On the bill: {scan.items.join(', ')}</Text>
      ) : null}

      <Text style={s.fieldLabel}>Amount</Text>
      <View style={local.amountBox}>
        <Text style={local.rupee}>₹</Text>
        <TextInput
          style={local.amount}
          value={amount}
          onChangeText={setAmount}
          placeholder="0"
          placeholderTextColor={colors.faint}
          keyboardType="decimal-pad"
          autoFocus={!scan}
          accessibilityLabel="Amount in rupees"
        />
      </View>

      <Field label="What was it for?" value={title} onChangeText={setTitle} placeholder={spendCat(category).label} maxLength={60} />

      <Text style={s.fieldLabel}>Category</Text>
      <View style={local.cats}>
        {SPEND_CATS.map(([key, label, icon, color]) => {
          const on = category === key;
          return (
            <TouchableOpacity key={key} onPress={() => setCategory(key)} activeOpacity={0.85}
              style={[local.cat, on && { borderColor: color, backgroundColor: colors.surface }]}
              accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label}>
              <View style={[local.catDot, { backgroundColor: on ? color : colors.tint }]}>
                <Ionicons name={icon} size={16} color={on ? '#FFFFFF' : colors.inkSoft} />
              </View>
              <Text style={[local.catText, on && { color: colors.ink, fontWeight: '800' }]} numberOfLines={1}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={s.fieldLabel}>When</Text>
      <View style={s.quickRow}>
        {quick.map(([label, v]) => <Pill key={label} small label={label} active={day === v} onPress={() => setDay(v)} />)}
        <Pill small icon="calendar-outline" label={other ? spendDay(day) : 'Other day'} active={other} onPress={() => setPicking(true)} />
      </View>

      <Button title={busy ? 'Saving...' : 'Save spending'} icon="checkmark" onPress={save} disabled={busy} style={{ marginTop: 14 }} />

      <DateTimeSheet
        visible={picking}
        dateOnly
        value={{ y, mo, d, h: 12, m: 0 }}
        onCancel={() => setPicking(false)}
        onSave={(v) => {
          setPicking(false);
          const chosen = new Date(v.y, v.mo - 1, v.d);
          if (chosen > new Date()) return Alert.alert('Pick a past day', 'Spending is saved on the day it happened.');
          setDay(isoDay(chosen));
        }}
      />
    </Sheet>
  );
}

const local = StyleSheet.create({
  items: { fontSize: 14, color: colors.inkSoft, marginBottom: 12, lineHeight: 20 },
  amountBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 20, paddingHorizontal: 18, marginBottom: 14, borderWidth: 1.5, borderColor: colors.line },
  rupee: { fontSize: 30, fontWeight: '800', color: colors.muted, marginRight: 6 },
  amount: { flex: 1, fontSize: 34, fontWeight: '800', color: colors.ink, paddingVertical: 12, letterSpacing: -0.5 },
  cats: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 8 },
  cat: { width: '48.5%', flexDirection: 'row', alignItems: 'center', backgroundColor: colors.tintQuiet, borderRadius: 16, borderWidth: 2, borderColor: 'transparent', paddingVertical: 8, paddingHorizontal: 8, marginBottom: 8 },
  catDot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  catText: { flex: 1, fontSize: 14, color: colors.inkSoft, fontWeight: '600' },
});
