import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity,
  useWindowDimensions, View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PENDING_PHONE_KEY } from '../PhoneSheet';
import { Logo } from '../components';
import { useAuth } from '../auth';
import { colors, isDark } from '../theme';

// ------------------------------------------------------------- the artwork
// Contour lines like a topographic map: a few groups of wobbly rings, drawn once.
function ring(cx, cy, r, seed) {
  const pts = [];
  const N = 36;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    const k = 1 + 0.14 * Math.sin(3 * t + seed) + 0.08 * Math.sin(5 * t + seed * 1.7) + 0.05 * Math.cos(2 * t - seed);
    pts.push([cx + Math.cos(t) * r * k * 1.25, cy + Math.sin(t) * r * k]);
  }
  // Smooth closed curve through the midpoints.
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d = `M ${mid(pts[N - 1], pts[0]).join(' ')}`;
  for (let i = 0; i < N; i++) {
    const p = pts[i];
    const m = mid(p, pts[(i + 1) % N]);
    d += ` Q ${p[0].toFixed(1)} ${p[1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
  }
  return `${d} Z`;
}

function Contours({ width, height }) {
  const paths = useMemo(() => {
    const centres = [[0.18, 0.22, 0.4], [0.82, 0.18, 1.3], [0.55, 0.62, 2.2], [0.05, 0.85, 3.1], [1.0, 0.8, 4.4]];
    const out = [];
    centres.forEach(([x, y, seed]) => {
      for (let i = 1; i <= 7; i++) out.push(ring(x * width, y * height, i * Math.min(width, height) * 0.075, seed + i * 0.35));
    });
    return out;
  }, [width, height]);
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      {paths.map((d, i) => <Path key={i} d={d} stroke="rgba(255,255,255,0.28)" strokeWidth={1.3} fill="none" />)}
    </Svg>
  );
}

/** Coloured header with contour lines and a soft wave where it meets the page. */
function WaveHeader({ height, flip }) {
  const { width } = useWindowDimensions();
  const h = height;
  // The wave: page colour rising from the bottom of the header.
  const wave = flip
    ? `M 0 ${h * 0.86} C ${width * 0.3} ${h * 0.98}, ${width * 0.55} ${h * 0.6}, ${width} ${h * 0.7} L ${width} ${h + 2} L 0 ${h + 2} Z`
    : `M 0 ${h * 0.72} C ${width * 0.35} ${h * 0.55}, ${width * 0.6} ${h * 1.02}, ${width} ${h * 0.78} L ${width} ${h + 2} L 0 ${h + 2} Z`;
  return (
    <View style={{ height: h, backgroundColor: colors.pink, overflow: 'hidden' }}>
      <Contours width={width} height={h} />
      <Svg width={width} height={h + 2} style={StyleSheet.absoluteFill}>
        <Path d={wave} fill={colors.paper} />
      </Svg>
    </View>
  );
}

// --------------------------------------------------------------- fields
function LineField({ label, icon, value, onChangeText, placeholder, secure, right, ...props }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ marginBottom: 22 }}>
      <Text style={st.label}>{label}</Text>
      <View style={[st.line, focus && { borderBottomColor: colors.pink }]}>
        <Ionicons name={icon} size={20} color={focus ? colors.pink : colors.muted} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.faint}
          secureTextEntry={secure}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={st.input}
          {...props}
        />
        {right || null}
      </View>
    </View>
  );
}

// --------------------------------------------------------------- screens
function Welcome({ onContinue }) {
  // Remino design (Stitch): logo tile, name, promise, what it does, privacy note, one big button.
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={st.wBody}>
        <View style={st.wLogo}><Logo size={96} /></View>
        <Text style={st.wName}>Remino AI</Text>
        <Text style={st.wPromise}>Your life. Organized by AI.</Text>
        <Text style={st.wLead}>Turn photos, bills, voice notes and typed thoughts into reminders you never miss.</Text>

        <View style={st.wCard}>
          {[
            ['scan-outline', 'Scan it', 'Bills, exam timetables, warranty cards, food labels'],
            ['mic-outline', 'Say it', 'Tap the mic and speak your reminder'],
            ['people-outline', 'Share it', 'Bills, groceries and chat with your family'],
          ].map(([icon, h, b]) => (
            <View key={h} style={st.wRow}>
              <View style={st.wIcon}><Ionicons name={icon} size={20} color="#FFFFFF" /></View>
              <View style={{ flex: 1 }}>
                <Text style={st.wRowTitle}>{h}</Text>
                <Text style={st.wRowText}>{b}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={st.wPrivacy}>
          <Ionicons name="lock-closed-outline" size={16} color={colors.inkSoft} />
          <Text style={st.wPrivacyText}>Private and secure. ID photos stay on your phone.</Text>
        </View>
      </ScrollView>
      <View style={st.wFoot}>
        <TouchableOpacity onPress={onContinue} style={st.wBtn} accessibilityRole="button" accessibilityLabel="Get started">
          <Text style={st.wBtnText}>Get started</Text>
          <Ionicons name="arrow-forward" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

function SignIn({ onBack }) {
  const { signIn, signUp, resetPassword } = useAuth();
  const { height } = useWindowDimensions();
  const [mode, setMode] = useState('signin'); // signin | signup
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [mobile, setMobile] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const signup = mode === 'signup';

  const submit = async () => {
    if (!email.trim() || !password) return setError('Enter your email and password.');
    setBusy(true);
    setError(null);
    try {
      if (signup && mobile.replace(/\D/g, '').length >= 10) {
        // Checked with a WhatsApp code on the next screen (Home), once the account exists.
        try { await AsyncStorage.setItem(PENDING_PHONE_KEY, mobile.trim()); } catch {}
      }
      await (signup ? signUp(email, password, remember) : signIn(email, password, remember));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const forgot = async () => {
    if (!email.trim()) return setError('Type your email first, then tap Forgot password.');
    setBusy(true);
    try {
      await resetPassword(email);
      Alert.alert('Check your email', `We sent a link to ${email.trim()} to choose a new password.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.paper }} >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
        <WaveHeader height={height * 0.34} flip />
        <TouchableOpacity onPress={onBack} style={st.back} accessibilityLabel="Back to welcome">
          <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={st.form}>
          <Text style={st.title}>{signup ? 'Sign up' : 'Sign in'}</Text>
          <View style={st.underline} />

          <LineField label="Email" icon="mail-outline" value={email} onChangeText={setEmail} placeholder="you@example.com"
            autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          <LineField label="Password" icon="lock-closed-outline" value={password} onChangeText={setPassword}
            placeholder={signup ? 'At least 6 characters' : 'Your password'} secure={!show} autoCapitalize="none" onSubmitEditing={submit}
            right={
              <TouchableOpacity onPress={() => setShow(!show)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={show ? 'Hide password' : 'Show password'}>
                <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.muted} />
              </TouchableOpacity>
            } />
          {signup ? (
            <LineField label="Mobile number (optional)" icon="logo-whatsapp" value={mobile} onChangeText={setMobile}
              placeholder="For WhatsApp reminders" keyboardType="phone-pad" autoComplete="tel" maxLength={16} />
          ) : null}

          <View style={st.optRow}>
            <TouchableOpacity onPress={() => setRemember(!remember)} style={st.remember} accessibilityRole="checkbox" accessibilityState={{ checked: remember }}>
              <View style={[st.box, remember && { backgroundColor: colors.pink, borderColor: colors.pink }]}>
                {remember ? <Ionicons name="checkmark" size={12} color="#FFFFFF" /> : null}
              </View>
              <Text style={st.optText}>Remember me</Text>
            </TouchableOpacity>
            {!signup ? (
              <TouchableOpacity onPress={forgot} disabled={busy} accessibilityRole="button">
                <Text style={st.link}>Forgot password?</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {error ? (
            <View style={st.error}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.red} />
              <Text style={st.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={{ flex: 1, minHeight: 24 }} />
          <TouchableOpacity onPress={submit} disabled={busy} style={[st.primary, busy && { opacity: 0.6 }]} accessibilityRole="button">
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={st.primaryText}>{signup ? 'Create account' : 'Sign in'}</Text>}
          </TouchableOpacity>
          <View style={st.switchRow}>
            <Text style={st.switchText}>{signup ? 'Already have an account? ' : "Don't have an account? "}</Text>
            <TouchableOpacity onPress={() => { setMode(signup ? 'signin' : 'signup'); setError(null); }} accessibilityRole="button">
              <Text style={st.link}>{signup ? 'Sign in' : 'Sign up'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export default function LoginScreen() {
  const [step, setStep] = useState('welcome');
  return step === 'welcome' ? <Welcome onContinue={() => setStep('signin')} /> : <SignIn onBack={() => setStep('welcome')} />;
}

const st = StyleSheet.create({
  wBody: { alignItems: 'center', paddingHorizontal: 24, paddingTop: 36, paddingBottom: 24 },
  wLogo: { borderRadius: 26, backgroundColor: '#4B3CC8', elevation: 8, shadowColor: '#4B3CC8', shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } },
  wName: { fontSize: 34, fontWeight: '800', color: colors.pinkDeep, marginTop: 20, letterSpacing: -0.8 },
  wPromise: { fontSize: 19, fontWeight: '700', color: colors.ink, marginTop: 6 },
  wLead: { fontSize: 15.5, color: colors.muted, textAlign: 'center', lineHeight: 22, marginTop: 8, maxWidth: 320 },
  wCard: { alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: 28, padding: 18, marginTop: 26, elevation: 2, shadowColor: '#1A1B21', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  wRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9 },
  wIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  wRowTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  wRowText: { fontSize: 13.5, color: colors.muted, marginTop: 2, lineHeight: 18 },
  wPrivacy: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.tint, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, marginTop: 20 },
  wPrivacyText: { fontSize: 13.5, color: colors.inkSoft, marginLeft: 8 },
  wFoot: { paddingHorizontal: 24, paddingBottom: 18 },
  wBtn: { height: 58, borderRadius: 29, backgroundColor: colors.pink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#5B4BDB', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
  wBtnText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800', marginRight: 8 },
  brandName: { fontSize: 24, fontWeight: '800', color: colors.ink },
  welcomeBody: { paddingHorizontal: 28, marginTop: 4 },
  big: { fontSize: 38, fontWeight: '800', color: colors.ink, letterSpacing: -0.5 },
  lead: { fontSize: 16, color: colors.muted, lineHeight: 24, marginTop: 12 },
  continueRow: { position: 'absolute', right: 24, bottom: 28 },
  continueBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  continueText: { fontSize: 16, fontWeight: '700', color: colors.inkSoft, marginRight: 12 },
  arrow: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },

  back: { position: 'absolute', top: 44, left: 16, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  form: { flex: 1, paddingHorizontal: 28, paddingBottom: 28, marginTop: -6 },
  title: { fontSize: 32, fontWeight: '800', color: colors.ink, letterSpacing: -0.4 },
  underline: { width: 64, height: 3, borderRadius: 2, backgroundColor: colors.pink, marginTop: 4, marginBottom: 28 },
  label: { fontSize: 15, fontWeight: '700', color: colors.ink, marginBottom: 8 },
  line: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1.5, borderBottomColor: colors.lineStrong, paddingBottom: 6 },
  input: { flex: 1, fontSize: 16, color: colors.ink, marginLeft: 10, paddingVertical: 6 },
  optRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: -4 },
  remember: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  optText: { fontSize: 14, fontWeight: '600', color: colors.ink },
  link: { fontSize: 14, fontWeight: '700', color: isDark ? colors.pinkDeep : colors.pink },
  error: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: colors.redSoft, borderRadius: 12, padding: 10, marginTop: 16 },
  errorText: { flex: 1, marginLeft: 8, color: colors.ink, fontSize: 14, lineHeight: 20 },
  primary: { minHeight: 54, borderRadius: 14, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  switchRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 16 },
  switchText: { fontSize: 14, color: colors.muted },
});
