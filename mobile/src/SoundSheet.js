import React from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Banner, Sheet } from './components';
import { ALARM_TONES, TONES, inExpoGo, previewSound } from './sounds';
import { colors } from './theme';

/**
 * Pick the sound for reminders (kind 'tone') or for alarms (kind 'alarm').
 * The play button sends a real notification, so you hear it exactly as a reminder sounds.
 */
export default function SoundSheet({ kind, value, onClose, onPick }) {
  const list = kind === 'alarm' ? ALARM_TONES : TONES;
  const play = async (key) => {
    try { await previewSound(kind, key); } catch (e) { Alert.alert('Could not play it', e.message); }
  };
  return (
    <Sheet visible={!!kind} onClose={onClose} title={kind === 'alarm' ? 'Alarm sound' : 'Reminder sound'}>
      {inExpoGo() ? (
        <Banner tone="info" text="Expo Go can only play your phone's default sound. Your choice is saved and plays in the installed app (see docs/BUILD_APK.md)." />
      ) : null}
      <Text style={local.lead}>
        {kind === 'alarm'
          ? 'Used for reminders with "Remind me with alarm" on. It plays at alarm volume, even on silent.'
          : 'Used for every reminder alert, budget alert and check-in.'}
      </Text>
      <View style={local.panel}>
        {list.map(([key, label], i) => {
          const on = value === key;
          return (
            <View key={key} style={[local.row, i > 0 && local.line]}>
              <TouchableOpacity onPress={() => onPick(key)} style={local.pick} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={label}>
                <View style={[local.radio, on && local.radioOn]}>{on ? <View style={local.radioDot} /> : null}</View>
                <Text style={[local.label, on && { fontWeight: '800' }]}>{label}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => play(key)} style={local.play} accessibilityRole="button" accessibilityLabel={`Play ${label}`}>
                <Ionicons name="play" size={16} color={colors.pinkDeep} />
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

const local = StyleSheet.create({
  lead: { fontSize: 14, color: colors.inkSoft, lineHeight: 20, marginBottom: 12 },
  panel: { backgroundColor: colors.surface, borderRadius: 20, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center' },
  line: { borderTopWidth: 1, borderTopColor: colors.line },
  pick: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 15 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  radioOn: { borderColor: colors.pink },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.pink },
  label: { fontSize: 16, color: colors.ink, fontWeight: '600' },
  play: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center' },
});
