import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from './api';
import { useApp } from './AppContext';
import { Button, Pill, Sheet, s } from './components';
import { SPEND_CATS, rupees } from './money';
import { colors } from './theme';

const WARN = [70, 80, 90];
const num = (t) => Number(String(t || '').replace(/[₹,\s]/g, '')) || 0;

/** Set the monthly budget, when to be warned, and optional limits per category. */
export default function BudgetSetupSheet({ visible, onClose, budget }) {
  const { setBudget } = useApp();
  const [total, setTotal] = useState('');
  const [warn, setWarn] = useState(80);
  const [limits, setLimits] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setTotal(budget && budget.monthly_limit ? String(budget.monthly_limit) : '');
    setWarn((budget && budget.alert_at) || 80);
    const l = {};
    Object.entries((budget && budget.limits) || {}).forEach(([k, v]) => { l[k] = String(v); });
    setLimits(l);
    setBusy(false);
  }, [visible, budget]);

  const catSum = Object.values(limits).reduce((t, v) => t + num(v), 0);

  const save = async (off) => {
    const monthly = off ? 0 : num(total);
    if (!off && monthly <= 0) return Alert.alert('Add your monthly budget', 'Type how much you want to spend in a month, in rupees.');
    const body = { monthly_limit: monthly, alert_at: warn, limits: {} };
    Object.entries(limits).forEach(([k, v]) => { if (num(v) > 0) body.limits[k] = num(v); });
    setBusy(true);
    try {
      setBudget(await api.setBudget(body));
      onClose();
    } catch (e) {
      Alert.alert('Could not save', e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Monthly budget">
      <Text style={s.fieldLabel}>How much do you want to spend in a month?</Text>
      <View style={local.amountBox}>
        <Text style={local.rupee}>₹</Text>
        <TextInput style={local.amount} value={total} onChangeText={setTotal} placeholder="15000" placeholderTextColor={colors.faint}
          keyboardType="number-pad" accessibilityLabel="Monthly budget in rupees" />
      </View>

      <Text style={s.fieldLabel}>Warn me when I have used</Text>
      <View style={s.quickRow}>
        {WARN.map((w) => <Pill key={w} small label={`${w}%`} active={warn === w} onPress={() => setWarn(w)} />)}
      </View>
      <Text style={local.hint}>You get a phone alert at {warn}% and again if you go over. With WhatsApp linked, it comes there too.</Text>

      <Text style={[s.fieldLabel, { marginTop: 16 }]}>Limits for categories (optional)</Text>
      <View style={local.panel}>
        {SPEND_CATS.map(([key, label, icon, color], i) => (
          <View key={key} style={[local.row, i > 0 && local.rowLine]}>
            <View style={[local.dot, { backgroundColor: color }]}><Ionicons name={icon} size={15} color="#FFFFFF" /></View>
            <Text style={local.label} numberOfLines={1}>{label}</Text>
            <Text style={local.small}>₹</Text>
            <TextInput
              style={local.input}
              value={limits[key] || ''}
              onChangeText={(t) => setLimits((l) => ({ ...l, [key]: t }))}
              placeholder="No limit"
              placeholderTextColor={colors.faint}
              keyboardType="number-pad"
              accessibilityLabel={`${label} limit in rupees`}
            />
          </View>
        ))}
      </View>
      {catSum > 0 ? (
        <Text style={[local.hint, num(total) && catSum > num(total) && { color: colors.red }]}>
          Category limits add up to {rupees(catSum)}{num(total) ? ` of your ${rupees(num(total))}` : ''}.
        </Text>
      ) : null}

      <Button title={busy ? 'Saving...' : 'Save budget'} icon="checkmark" onPress={() => save(false)} disabled={busy} style={{ marginTop: 14 }} />
      {budget && budget.monthly_limit ? <Button kind="ghost" title="Turn off the budget" onPress={() => save(true)} disabled={busy} /> : null}
    </Sheet>
  );
}

const local = StyleSheet.create({
  amountBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 20, paddingHorizontal: 18, marginBottom: 14, borderWidth: 1.5, borderColor: colors.line },
  rupee: { fontSize: 28, fontWeight: '800', color: colors.muted, marginRight: 6 },
  amount: { flex: 1, fontSize: 30, fontWeight: '800', color: colors.ink, paddingVertical: 10 },
  hint: { fontSize: 13, color: colors.muted, lineHeight: 18, marginTop: 4 },
  panel: { backgroundColor: colors.surface, borderRadius: 20, paddingHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  rowLine: { borderTopWidth: 1, borderTopColor: colors.line },
  dot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  label: { flex: 1, fontSize: 15, color: colors.ink, fontWeight: '600' },
  small: { fontSize: 15, color: colors.muted, marginRight: 2 },
  input: { width: 96, fontSize: 16, fontWeight: '700', color: colors.ink, paddingVertical: 8, textAlign: 'right' },
});
