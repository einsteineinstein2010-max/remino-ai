import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Ring from './Ring';
import { budgetLine, rupees, statusTone } from './money';
import { colors } from './theme';

/** Home: this month's budget in one row. Tapping opens My Life > Monthly Budget. */
export default function BudgetCard({ budget: b, onPress }) {
  if (!b) return null;
  if (!b.monthly_limit) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={local.card} accessibilityRole="button" accessibilityLabel="Set a monthly budget">
        <View style={local.icon}><Ionicons name="wallet-outline" size={24} color={colors.pinkDeep} /></View>
        <View style={local.body}>
          <Text style={local.label}>Monthly budget</Text>
          <Text style={local.main}>{b.spent ? `${rupees(b.spent)} spent this month` : 'Set a monthly budget'}</Text>
          <Text style={local.sub}>Get a warning before you overspend</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.faint} />
      </TouchableOpacity>
    );
  }
  const t = statusTone(b.status);
  const over = b.status === 'over';
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={[local.card, b.status !== 'ok' && { borderColor: t.bar }]}
      accessibilityRole="button" accessibilityLabel={`Monthly budget. ${over ? `${rupees(-b.left)} over` : `${rupees(b.left)} left`} of ${rupees(b.monthly_limit)}. ${budgetLine(b)}. Open`}>
      <Ring value={over ? 100 : b.pct} size={58} stroke={7} color={t.bar}>
        <Text style={[local.pct, over && { color: colors.red }]}>{b.pct}%</Text>
      </Ring>
      <View style={local.body}>
        <Text style={local.label} numberOfLines={1}>Monthly budget of {rupees(b.monthly_limit)}</Text>
        <Text style={[local.main, over && { color: colors.red }]} numberOfLines={1}>
          {over ? `${rupees(-b.left)} over` : `${rupees(b.left)} left`}
        </Text>
        <Text style={[local.sub, b.status !== 'ok' && { color: t.text, fontWeight: '700' }]} numberOfLines={1}>
          {b.status === 'near' ? `Close to your limit, ${b.days_left} ${b.days_left === 1 ? 'day' : 'days'} left` : budgetLine(b)}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.faint} />
    </TouchableOpacity>
  );
}

const local = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 24, padding: 14, marginTop: 12, borderWidth: 1.5, borderColor: colors.surface },
  icon: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, marginLeft: 14, marginRight: 6 },
  pct: { fontSize: 14, fontWeight: '800', color: colors.ink },
  label: { fontSize: 13, fontWeight: '700', color: colors.muted },
  main: { fontSize: 18, fontWeight: '800', color: colors.ink, marginTop: 1, letterSpacing: -0.3 },
  sub: { fontSize: 13, color: colors.muted, marginTop: 2 },
});
