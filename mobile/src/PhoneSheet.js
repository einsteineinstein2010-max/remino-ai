import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';
import { Banner, Button, Sheet } from './components';
import { colors } from './theme';

export const PENDING_PHONE_KEY = 'remino.pendingPhone';
const WA_GREEN = '#25D366';

/**
 * Add a WhatsApp number (optional): type it, get a 6-digit code on WhatsApp, type the code.
 * In demo mode (server not connected to WhatsApp) the code is shown here instead.
 * onDone(profile) runs after the number is checked.
 */
export default function PhoneSheet({ visible, initialPhone = '', onClose, onDone }) {
  const [step, setStep] = useState('number'); // number | code
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null);     // response of /me/phone/start
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [wait, setWait] = useState(0);
  const timer = useRef(null);

  useEffect(() => {
    if (!visible) return undefined;
    setStep('number'); setPhone(initialPhone || ''); setCode(''); setSent(null); setError(null);
    return () => clearInterval(timer.current);
  }, [visible, initialPhone]);

  const countdown = (s) => {
    setWait(s);
    clearInterval(timer.current);
    timer.current = setInterval(() => setWait((w) => { if (w <= 1) { clearInterval(timer.current); return 0; } return w - 1; }), 1000);
  };

  const send = async () => {
    const digits = phone.replace(/[^\d+]/g, '');
    if (digits.replace('+', '').length < 10) return setError('Enter your 10-digit mobile number.');
    setBusy(true); setError(null);
    try {
      const out = await api.phoneStart(digits);
      setSent(out); setStep('code'); setCode(''); countdown(45);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (code.trim().length !== 6) return setError('Type the 6-digit code.');
    setBusy(true); setError(null);
    try {
      const profile = await api.phoneVerify(code.trim());
      try { await AsyncStorage.removeItem(PENDING_PHONE_KEY); } catch {}
      onDone && onDone(profile);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    try { await AsyncStorage.removeItem(PENDING_PHONE_KEY); } catch {}
    onClose && onClose();
  };

  return (
    <Sheet visible={visible} onClose={close} title={step === 'number' ? 'Add your WhatsApp number' : 'Enter the code'}>
      <View style={st.head}>
        <View style={st.waIcon}><Ionicons name="logo-whatsapp" size={26} color="#FFFFFF" /></View>
        <Text style={st.lead}>
          {step === 'number'
            ? 'Optional. Remino will also send your reminders to WhatsApp, like "Netflix renews tomorrow". We send a code to check the number is yours.'
            : `We sent a 6-digit code on WhatsApp to ${sent ? sent.sent_to : 'your number'}. It works for 10 minutes.`}
        </Text>
      </View>

      {step === 'number' ? (
        <>
          <View style={st.phoneRow}>
            <View style={st.cc}><Text style={st.ccText}>+91</Text></View>
            <TextInput
              style={st.phoneInput} value={phone} onChangeText={setPhone} placeholder="98765 43210" placeholderTextColor={colors.faint}
              keyboardType="phone-pad" autoFocus maxLength={16} accessibilityLabel="Mobile number" textContentType="telephoneNumber" autoComplete="tel"
            />
          </View>
          <Text style={st.small}>Outside India? Type + and your country code first.</Text>
          {error ? <Text style={st.error}>{error}</Text> : null}
          <Button icon="logo-whatsapp" title={busy ? 'Sending...' : 'Send code on WhatsApp'} onPress={send} disabled={busy} />
          <Button kind="ghost" small title="Not now" onPress={close} style={{ alignSelf: 'center' }} />
        </>
      ) : (
        <>
          {sent && sent.demo ? (
            <Banner text={`Demo mode: WhatsApp is not connected on the server, so nothing was sent.${sent.dev_code ? ` Your code is ${sent.dev_code}.` : ''}`} />
          ) : null}
          <TextInput
            style={st.codeInput} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} placeholder="••••••" placeholderTextColor={colors.faint}
            keyboardType="number-pad" autoFocus maxLength={6} accessibilityLabel="6-digit code" textContentType="oneTimeCode" autoComplete="sms-otp"
            onSubmitEditing={verify}
          />
          {error ? <Text style={st.error}>{error}</Text> : null}
          <Button icon="checkmark-circle-outline" title={busy ? 'Checking...' : 'Verify number'} onPress={verify} disabled={busy || code.length !== 6} />
          <View style={st.links}>
            <TouchableOpacity onPress={() => { setStep('number'); setError(null); }} accessibilityRole="button"><Text style={st.link}>Change number</Text></TouchableOpacity>
            <TouchableOpacity onPress={send} disabled={wait > 0 || busy} accessibilityRole="button">
              {busy ? <ActivityIndicator size="small" color={colors.pink} /> : <Text style={[st.link, wait > 0 && { color: colors.muted }]}>{wait > 0 ? `Resend in ${wait}s` : 'Resend code'}</Text>}
            </TouchableOpacity>
          </View>
        </>
      )}
    </Sheet>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 16 },
  waIcon: { width: 46, height: 46, borderRadius: 23, backgroundColor: WA_GREEN, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  lead: { flex: 1, fontSize: 14.5, lineHeight: 20, color: colors.inkSoft },
  phoneRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1.5, borderColor: colors.line },
  cc: { paddingHorizontal: 14, paddingVertical: 14, borderRightWidth: 1.5, borderRightColor: colors.line },
  ccText: { fontSize: 17, fontWeight: '700', color: colors.ink },
  phoneInput: { flex: 1, fontSize: 19, fontWeight: '600', color: colors.ink, paddingHorizontal: 14, paddingVertical: 12, letterSpacing: 1 },
  small: { fontSize: 12.5, color: colors.muted, marginTop: 6, marginBottom: 12 },
  codeInput: { fontSize: 30, fontWeight: '800', letterSpacing: 12, textAlign: 'center', color: colors.ink, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1.5, borderColor: colors.pink, paddingVertical: 14, marginBottom: 12 },
  error: { color: colors.red, fontSize: 14, marginBottom: 10 },
  links: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, paddingHorizontal: 6 },
  link: { fontSize: 14.5, fontWeight: '700', color: colors.pinkDeep, paddingVertical: 8 },
});
