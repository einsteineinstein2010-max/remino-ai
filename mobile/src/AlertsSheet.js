import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from './AppContext';
import { Button, Panel, Sheet } from './components';
import { alertDayTime, alertStatus, allowAlerts, allowExactTiming, getPlannedAlerts, sendTestNotification } from './notifications';
import { colors } from './theme';

const SHOW = 8;

function StatusRow({ icon, ok, text, action, onAction }) {
  return (
    <View style={st.status}>
      <View style={[st.statusIcon, { backgroundColor: ok ? colors.okSoft : colors.redSoft }]}>
        <Ionicons name={icon} size={18} color={ok ? colors.ok : colors.red} />
      </View>
      <Text style={st.statusText}>{text}</Text>
      {action ? (
        <TouchableOpacity onPress={onAction} style={st.fix} accessibilityRole="button" accessibilityLabel={action}>
          <Text style={st.fixText}>{action}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/**
 * Profile > Reminder alerts: is this phone allowed to ring, which alerts are set, and a test alert.
 * Opened when someone says "I did not get my reminder".
 */
export default function AlertsSheet({ visible, onClose }) {
  const { checkAlerts, reload } = useApp();
  const [status, setStatus] = useState(null);
  const [plan, setPlan] = useState([]);
  const [sent, setSent] = useState(false);

  const refresh = useCallback(async () => {
    setStatus(await alertStatus());
    setPlan(getPlannedAlerts());
    if (checkAlerts) checkAlerts();
  }, [checkAlerts]);

  useEffect(() => {
    if (!visible) return;
    setSent(false);
    // Re-set every alert from the Timeline first, so the list below is what the phone really has.
    Promise.resolve(reload && reload()).catch(() => {}).finally(refresh);
  }, [visible, reload, refresh]);

  const turnOn = async () => { await allowAlerts(); refresh(); };
  const exact = async () => { await allowExactTiming(); refresh(); };
  const test = async () => {
    try { await sendTestNotification(); setSent(true); } catch { setSent(false); }
  };

  const lost = status && status.count === 0 && plan.length > 0;
  return (
    <Sheet visible={visible} onClose={onClose} title="Reminder alerts">
      <Panel inset={60}>
        {status ? (
          <StatusRow
            icon={status.allowed ? 'notifications' : 'notifications-off'}
            ok={status.allowed}
            text={status.allowed ? 'Alerts are on for this phone.' : 'Alerts are off, so reminders cannot ring.'}
            action={status.allowed ? null : 'Turn on'}
            onAction={turnOn}
          />
        ) : null}
        {status && status.exact === false ? (
          <StatusRow icon="alarm-outline" ok={false} text="Alerts may come a few minutes late." action="Fix" onAction={exact} />
        ) : null}
        {lost ? (
          <StatusRow icon="warning-outline" ok={false} text="The phone has not saved the alerts. Close Remino and open it again." />
        ) : null}
      </Panel>

      <Button icon="paper-plane-outline" title="Send a test alert" onPress={test} style={{ marginTop: 14 }} />
      {sent ? <Text style={st.sent}>Coming in 5 seconds. You can lock the phone to see it on the lock screen.</Text> : null}

      <Text style={st.h}>Next alerts</Text>
      {plan.length ? (
        <Panel inset={96}>
          {plan.slice(0, SHOW).map((a, i) => {
            const [day, time] = alertDayTime(a.at);
            return (
              <View key={`${a.at}${a.title}${i}`} style={st.row}>
                <View style={st.when}>
                  <Text style={st.day} numberOfLines={1}>{day}</Text>
                  <Text style={st.time}>{time}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={st.title} numberOfLines={1}>{a.title}</Text>
                  <Text style={st.body} numberOfLines={2}>{a.body}</Text>
                </View>
              </View>
            );
          })}
        </Panel>
      ) : (
        <Text style={st.empty}>No alerts are set. Add a reminder with a date and time, and it alerts at that time.</Text>
      )}
      {plan.length > SHOW ? <Text style={st.more}>{plan.length - SHOW} more after these.</Text> : null}

      <Text style={st.tip}>
        Every reminder alerts at its own time, plus any earlier alerts it has (for example 1 day before a bill).
        Not getting alerts when Remino is closed? In your phone's settings, open Expo Go (Remino runs inside it while
        testing) and set battery use to Unrestricted. On Xiaomi, Redmi, Realme, Oppo and Vivo phones, also turn on Autostart.
      </Text>
    </Sheet>
  );
}

const st = StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 12 },
  statusIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  statusText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.ink, lineHeight: 20 },
  fix: { backgroundColor: colors.pink, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, marginLeft: 8 },
  fixText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  sent: { fontSize: 13, color: colors.ok, textAlign: 'center', marginTop: 4, lineHeight: 18 },
  h: { fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: 20, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, paddingHorizontal: 12 },
  when: { width: 72, marginRight: 12 },
  day: { fontSize: 12, fontWeight: '700', color: colors.muted },
  time: { fontSize: 15, fontWeight: '800', color: colors.ink, marginTop: 1 },
  title: { fontSize: 15, fontWeight: '700', color: colors.ink },
  body: { fontSize: 13, color: colors.muted, marginTop: 2, lineHeight: 18 },
  empty: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  more: { fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: 8 },
  tip: { fontSize: 12.5, color: colors.muted, lineHeight: 18, marginTop: 18 },
});
