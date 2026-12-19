import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { Sheet } from './components';
import { colors, hero } from './theme';

function Ring({ value, size = 104, stroke = 11, track = colors.tint, tone, text = colors.ink, sub = colors.muted }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const fill = tone || (value >= 80 ? colors.ok : value >= 55 ? colors.mark : colors.red);
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={fill} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - value / 100)} rotation={-90} origin={`${size / 2}, ${size / 2}`}
        />
      </Svg>
      <View style={st.ringCenter} pointerEvents="none">
        <Text style={[st.score, { color: text, fontSize: size * 0.29 }]}>{value}</Text>
        {size >= 90 ? <Text style={[st.outOf, { color: sub }]}>/100</Text> : null}
      </View>
    </View>
  );
}

function verdict(n) {
  if (n >= 90) return 'Everything is on track';
  if (n >= 75) return 'Well organised';
  if (n >= 55) return 'A few things need you';
  return 'Needs attention';
}

/**
 * Life Admin Score. On Home it sits inside the purple top card as one row (ring, verdict,
 * three numbers). Tapping it opens the full breakdown: what lowers it and how to fix it.
 */
export default function LifeScoreCard({ data }) {
  const [open, setOpen] = useState(false);
  if (!data) return null;
  const nums = [
    data.tasks_total ? `${data.tasks_done}/${data.tasks_total} tasks done` : null,
    data.bills_total ? `${data.bills_paid}/${data.bills_total} bills paid` : null,
  ].filter(Boolean).join(', ') || (data.pending_deadlines ? `${data.pending_deadlines} due this week` : 'Nothing due this week');
  const rows = [
    ['checkbox-outline', 'Tasks completed (last 30 days)', data.tasks_total ? `${data.tasks_done} / ${data.tasks_total}` : 'None due'],
    ['receipt-outline', 'Bills paid (last 60 days)', data.bills_total ? `${data.bills_paid} / ${data.bills_total}` : 'None due'],
    ['calendar-outline', 'Pending deadlines (7 days)', String(data.pending_deadlines)],
    ['alert-circle-outline', 'Overdue', String(data.overdue)],
    ['folder-open-outline', 'Documents expiring (30 days)', String(data.documents_expiring)],
    ['cube-outline', 'Products needing attention', String(data.products_attention)],
  ];
  return (
    <>
      <TouchableOpacity activeOpacity={0.85} onPress={() => setOpen(true)} style={st.row} accessibilityRole="button" accessibilityLabel={`Life Admin Score ${data.score} out of 100. ${verdict(data.score)}. Open details`}>
        <Ring value={data.score} size={62} stroke={7} track={hero.line} tone={hero.fg} text={hero.fg} />
        <View style={st.rowBody}>
          <Text style={st.rowLabel}>Life Admin Score</Text>
          <Text style={st.rowVerdict} numberOfLines={1}>{verdict(data.score)}</Text>
          <Text style={st.rowNums} numberOfLines={1}>{nums}</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={hero.fgSoft} />
      </TouchableOpacity>

      <Sheet visible={open} onClose={() => setOpen(false)} title="Your organisation overview">
        <View style={st.sheetTop}>
          <Ring value={data.score} />
          <View style={{ flex: 1, marginLeft: 16 }}>
            <Text style={st.verdictBig}>{verdict(data.score)}</Text>
            <Text style={st.noteSmall}>Starts at 100. Points come off only for things you can fix.</Text>
          </View>
        </View>
        <View style={st.panel}>
          {rows.map(([icon, l, v], i) => (
            <View key={l} style={[st.line, i > 0 && st.lineTop]}>
              <Ionicons name={icon} size={18} color={colors.pinkDeep} />
              <Text style={st.lineLabel}>{l}</Text>
              <Text style={st.lineValue}>{v}</Text>
            </View>
          ))}
        </View>
        {data.deductions.length ? (
          <>
            <Text style={st.h}>What lowers it</Text>
            <View style={st.panel}>
              {data.deductions.map((d, i) => (
                <View key={d.label} style={[st.line, i > 0 && st.lineTop]}>
                  <Text style={[st.lineLabel, { marginLeft: 0 }]}>{d.label}</Text>
                  <Text style={[st.lineValue, { color: colors.red }]}>-{d.points}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
        {data.tips.length ? (
          <>
            <Text style={st.h}>Quick wins</Text>
            {data.tips.map((t) => (
              <View key={t} style={st.tip}>
                <Ionicons name="arrow-up-circle" size={18} color={colors.ok} />
                <Text style={st.tipText}>{t}</Text>
              </View>
            ))}
          </>
        ) : null}
        <Text style={st.note}>{data.note}</Text>
      </Sheet>
    </>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBody: { flex: 1, marginLeft: 14, marginRight: 6 },
  rowLabel: { fontSize: 13, fontWeight: '700', color: hero.fgSoft },
  rowVerdict: { fontSize: 17, fontWeight: '800', color: hero.fg, marginTop: 1 },
  rowNums: { fontSize: 13, color: hero.fgSoft, marginTop: 3 },
  ringCenter: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  score: { fontWeight: '800', letterSpacing: -1 },
  outOf: { fontSize: 12, fontWeight: '700', marginTop: -2 },
  sheetTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  verdictBig: { fontSize: 20, fontWeight: '800', color: colors.ink },
  noteSmall: { fontSize: 13, color: colors.muted, marginTop: 4, lineHeight: 18 },
  panel: { backgroundColor: colors.surface, borderRadius: 20, paddingHorizontal: 14 },
  line: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  lineTop: { borderTopWidth: 1, borderTopColor: colors.line },
  lineLabel: { flex: 1, fontSize: 14, color: colors.ink, marginLeft: 10 },
  lineValue: { fontSize: 15, fontWeight: '800', color: colors.ink },
  h: { fontSize: 15, fontWeight: '800', color: colors.ink, marginTop: 16, marginBottom: 8 },
  tip: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  tipText: { flex: 1, fontSize: 14, color: colors.inkSoft, marginLeft: 8 },
  note: { fontSize: 12, color: colors.muted, marginTop: 16, lineHeight: 17, fontStyle: 'italic' },
});
