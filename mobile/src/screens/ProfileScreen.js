import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { api } from '../api';
import { useApp } from '../AppContext';
import { authEnabled, useAuth } from '../auth';
import { currentPrefs, setPref } from '../prefs';
import { Avatar, BOTTOM_SPACE, IconButton, Screen, SectionTitle, s } from '../components';
import { THEME_LIST, colors, fonts } from '../theme';
import PhoneSheet from '../PhoneSheet';
import AlertsSheet from '../AlertsSheet';
import SoundSheet from '../SoundSheet';
import ServerSheet from '../ServerSheet';
import { serverUrl } from '../api';
import { alarmToneLabel, ensureChannels, inExpoGo, toneLabel } from '../sounds';
import DeleteAccountSheet from '../DeleteAccountSheet';

/** Square crop -> 256 x 256 JPEG as a data URI (about 20 KB), small enough to store with the profile. */
async function shrinkPhoto(uri) {
  const IM = ImageManipulator;
  let out;
  if (IM.ImageManipulator && IM.ImageManipulator.manipulate) {
    const ctx = IM.ImageManipulator.manipulate(uri);
    ctx.resize({ width: 256, height: 256 });
    const img = await ctx.renderAsync();
    out = await img.saveAsync({ compress: 0.7, format: IM.SaveFormat.JPEG, base64: true });
  } else {
    out = await IM.manipulateAsync(uri, [{ resize: { width: 256, height: 256 } }], { compress: 0.7, format: IM.SaveFormat.JPEG, base64: true });
  }
  return `data:image/jpeg;base64,${out.base64}`;
}

function Stat({ icon, tone, iconColor, value, label }) {
  return (
    <View style={local.stat}>
      <View style={[local.statIcon, { backgroundColor: tone }]}><Ionicons name={icon} size={22} color={iconColor} /></View>
      <Text style={local.statValue}>{value}</Text>
      <Text style={local.statLabel}>{label}</Text>
    </View>
  );
}

function SettingRow({ icon, title, right, onPress, last }) {
  const Wrap = onPress ? TouchableOpacity : View;
  return (
    <Wrap onPress={onPress} activeOpacity={0.8} style={[local.setRow, !last && local.setDivider]}>
      <Ionicons name={icon} size={22} color={colors.ink} />
      <Text style={local.setTitle}>{title}</Text>
      {right}
    </Wrap>
  );
}

export default function ProfileScreen({ route, navigation }) {
  const { profile, saveProfile, refreshProfile, scheduled, reload, alerts } = useApp();
  const { user, signOut } = useAuth();
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [soundOpen, setSoundOpen] = useState(null); // 'tone' | 'alarm'
  const [serverOpen, setServerOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState(null);
  const [prefs, setPrefsState] = useState(currentPrefs());

  useFocusEffect(useCallback(() => { refreshProfile(); }, [refreshProfile]));

  useEffect(() => { api.health().then(setHealth).catch(() => setHealth(false)); }, []);

  // Profile is opened from the photo on Home and My Life, so it has its own way back.
  const back = () => (navigation.canGoBack && navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'));

  const displayName = (profile && profile.display_name) || (authEnabled && user && user.email ? user.email.split('@')[0] : 'Your name');

  const saveName = async () => {
    const n = name.trim();
    if (!n) return Alert.alert('Type a name', 'This is the name your family sees.');
    setBusy(true);
    try { await saveProfile({ display_name: n }); setEditing(false); } catch (e) { Alert.alert('Could not save', e.message); } finally { setBusy(false); }
  };

  const pickPhoto = async (fromCamera) => {
    try {
      let r;
      if (fromCamera) {
        const p = await ImagePicker.requestCameraPermissionsAsync();
        if (!p.granted) return Alert.alert('Camera permission is needed.');
        r = await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [1, 1], quality: 1 });
      } else {
        r = await ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect: [1, 1], quality: 1 });
      }
      if (r.canceled) return;
      setBusy(true);
      await saveProfile({ photo: await shrinkPhoto(r.assets[0].uri) });
    } catch (e) {
      Alert.alert('Could not set the photo', e.message);
    } finally {
      setBusy(false);
    }
  };

  const photoMenu = () => Alert.alert('Profile photo', 'Your family sees this photo.', [
    { text: 'Choose from gallery', onPress: () => pickPhoto(false) },
    { text: 'Take a photo', onPress: () => pickPhoto(true) },
    ...(profile && profile.photo ? [{ text: 'Remove photo', style: 'destructive', onPress: () => saveProfile({ photo: '' }).catch((e) => Alert.alert('Error', e.message)) }] : []),
    { text: 'Cancel', style: 'cancel' },
  ]);

  const restartFor = (changes, what) => Alert.alert(what, 'Remino restarts for a moment to apply it.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Apply', onPress: async () => {
      const restarted = await setPref(changes, true);
      setPrefsState(currentPrefs());
      if (!restarted) Alert.alert('Saved', 'Close Remino (swipe it away from Recent apps) and open it again to see the new look.');
    } },
  ]);

  const toggle24 = async (v) => { await setPref({ h24: v }); setPrefsState(currentPrefs()); };
  const pickSound = async (key) => {
    await setPref(soundOpen === 'alarm' ? { alarmTone: key } : { tone: key });
    setPrefsState(currentPrefs());
    try { await ensureChannels(); } catch {}
    reload(); // sets every alert again with the new sound
  };

  const wa = profile && profile.phone_verified && profile.phone
    ? `${profile.phone.slice(0, 3)} ${profile.phone.slice(3, 8)} ${profile.phone.slice(8)}` : null;
  const setWa = async (prefs) => {
    try { await api.waPrefs(prefs); refreshProfile(); } catch (e) { Alert.alert('Could not save', e.message); }
  };
  const waTest = async () => {
    try {
      await api.waTest();
      await refreshProfile();
      Alert.alert(health && health.whatsapp === 'demo' ? 'Demo mode' : 'Sent', health && health.whatsapp === 'demo'
        ? 'WhatsApp is not connected on the server, so the test message is shown below instead.'
        : 'Check WhatsApp on your phone for the test message.');
    } catch (e) { Alert.alert('Could not send', e.message); }
  };
  const removePhone = () => Alert.alert('Remove your number?', 'Reminders will stop coming to WhatsApp.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: async () => { try { await api.phoneRemove(); refreshProfile(); } catch (e) { Alert.alert('Error', e.message); } } },
  ]);
  const loadDemo = () => Alert.alert(
    'Add demo data?',
    'Adds sample history: two past mobile recharges, last year\'s bike insurance, a Netflix renewal, an assignment, bills and a warranty. Remino Radar and the Life Admin Score then have something to show. Only works while the server is in dev mode.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Add', onPress: async () => {
      try { const out = await api.demoData(); await reload(); Alert.alert('Demo data added', `${out.added} items added. Open Home to see Remino Radar and your score.`); } catch (e) { Alert.alert('Could not add demo data', e.message); }
    } }],
  );
  const reader = health ? { gemini: 'Gemini AI', anthropic: 'Claude AI', tesseract: 'offline reader', mock: 'demo mode' }[health.ai] || health.ai : null;

  return (
    <Screen>
      <View style={local.bar}>
        <IconButton icon="chevron-back" onPress={back} label="Back" />
        <Text style={local.barTitle}>Profile</Text>
        <View style={{ width: 46 }} />
      </View>
      <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
        {/* ---------------------------------------------------- who you are */}
        <View style={local.top}>
          <TouchableOpacity onPress={photoMenu} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Change profile photo">
            <Avatar name={displayName} photo={profile && profile.photo} size={96} color={colors.lavender} />
            <View style={local.camBadge}>
              {busy ? <ActivityIndicator size="small" color={colors.onInverse} /> : <Ionicons name="camera" size={15} color={colors.onInverse} />}
            </View>
          </TouchableOpacity>

          {editing ? (
            <View style={local.nameEdit}>
              <TextInput
                value={name}
                onChangeText={setName}
                autoFocus
                maxLength={30}
                placeholder="Your name"
                placeholderTextColor={colors.faint}
                style={local.nameInput}
                onSubmitEditing={saveName}
              />
              <TouchableOpacity onPress={saveName} style={local.nameSave} accessibilityLabel="Save name"><Ionicons name="checkmark" size={20} color="#FFFFFF" /></TouchableOpacity>
              <TouchableOpacity onPress={() => setEditing(false)} style={local.nameCancel} accessibilityLabel="Cancel"><Ionicons name="close" size={20} color={colors.ink} /></TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity onPress={() => { setName(profile && profile.display_name ? profile.display_name : ''); setEditing(true); }} style={local.nameRow} accessibilityRole="button" accessibilityLabel="Edit your name">
              <Text style={local.name}>{displayName}</Text>
              <Ionicons name="create-outline" size={20} color={colors.muted} style={{ marginLeft: 8 }} />
            </TouchableOpacity>
          )}
          <Text style={local.sub}>{profile && profile.display_name ? 'Your family sees this name' : 'Tap the pencil to set the name your family sees'}</Text>
        </View>

        <View style={local.stats}>
          <Stat icon="flame" tone={colors.amberSoft} iconColor="#E8890C" value={profile ? profile.streak : 0} label="Streak" />
          <Stat icon="trophy" tone={colors.lavenderSoft} iconColor={colors.lavender} value={profile ? profile.best_streak : 0} label="Best streak" />
          <Stat icon="checkmark-done" tone={colors.okSoft} iconColor={colors.ok} value={profile ? profile.routines_done : 0} label="Routines done" />
        </View>

        {/* ------------------------------------------------------ whatsapp */}
        <SectionTitle>WhatsApp reminders</SectionTitle>
        <View style={local.panel}>
          {wa ? (
            <>
              <SettingRow icon="logo-whatsapp" title={wa}
                right={<Text style={[local.setValue, { color: colors.ok }]}>Verified</Text>} />
              <SettingRow icon="notifications-outline" title="Send reminders and budget alerts"
                right={<Switch value={profile.wa_reminders !== false} onValueChange={(v) => setWa({ reminders: v })} trackColor={{ false: colors.lineStrong, true: colors.pink }} thumbColor="#FFFFFF" />} />
              <SettingRow icon="repeat-outline" title="Send routines"
                right={<Switch value={profile.wa_routines !== false} onValueChange={(v) => setWa({ routines: v })} trackColor={{ false: colors.lineStrong, true: colors.pink }} thumbColor="#FFFFFF" />} />
              <SettingRow icon="paper-plane-outline" title="Send a test message" onPress={waTest} />
              <SettingRow icon="swap-horizontal-outline" title="Change number" onPress={() => setPhoneOpen(true)} />
              <SettingRow icon="trash-outline" title="Remove number" onPress={removePhone} last />
            </>
          ) : (
            <SettingRow icon="logo-whatsapp" title="Add mobile number (optional)" onPress={() => setPhoneOpen(true)} last
              right={<Ionicons name="chevron-forward" size={18} color={colors.muted} />} />
          )}
        </View>
        {wa && profile.wa_outbox && profile.wa_outbox.length ? (
          <View style={local.outbox}>
            <Text style={local.outHead}>
              {health && health.whatsapp === 'demo' ? 'Demo mode: these are the messages Remino would send. Connect WhatsApp on the server to send them for real.' : 'Recent WhatsApp messages'}
            </Text>
            {profile.wa_outbox.slice(0, 5).map((m, i) => (
              <View key={`${m.at}${i}`} style={local.outMsg}>
                <Text style={local.outText}>{m.text}</Text>
                <Text style={[local.outMeta, String(m.status).startsWith('failed') && { color: colors.red }]}>
                  {new Date(m.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}, {m.status === 'sent' ? 'sent' : m.status === 'demo' ? 'not sent (demo)' : m.status === 'info' ? 'info' : m.status}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* --------------------------------------------------- appearance */}
        <SectionTitle>Appearance</SectionTitle>
        <View style={local.panel}>
          <View style={[local.themes, local.setDivider]}>
            {THEME_LIST.filter((t) => !t.special).map((t) => {
              const on = prefs.theme === t.key;
              return (
                <TouchableOpacity key={t.key} onPress={() => !on && restartFor({ theme: t.key }, `Use the ${t.label} theme?`)} style={local.themeWrap} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${t.label} theme`}>
                  <View style={[local.themeCard, on && { borderColor: colors.pink }]}>
                    {t.swatch.slice(0, 3).map((c, i) => <View key={c} style={[local.swatch, { backgroundColor: c }, i > 0 && { marginLeft: -7 }]} />)}
                    {on ? <View style={local.themeTick}><Ionicons name="checkmark" size={12} color="#FFFFFF" /></View> : null}
                  </View>
                  <Text style={[local.themeLabel, on && { color: colors.pinkDeep }]} numberOfLines={1}>{t.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {/* Special themes change the layout a little too: coloured number tiles and a tile grid. */}
          <View style={[local.special, local.setDivider]}>
            <Text style={local.specialHead}>Special themes</Text>
            <Text style={local.specialSub}>Bright cards and number tiles on Home and My Life.</Text>
            <View style={local.specialRow}>
              {THEME_LIST.filter((t) => t.special).map((t) => {
                const on = prefs.theme === t.key;
                const pv = t.preview;
                return (
                  <TouchableOpacity key={t.key} onPress={() => !on && restartFor({ theme: t.key }, `Use the ${t.label} theme?`)} style={local.specialWrap} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${t.label} special theme`}>
                    <View style={[local.mock, { backgroundColor: pv.bg }, on && { borderColor: colors.pink }]}>
                      <View style={[local.mockHero, { backgroundColor: pv.hero }]} />
                      <View style={local.mockGrid}>
                        {pv.tiles.map((c, i) => <View key={`${c}${i}`} style={[local.mockTile, { backgroundColor: c }]} />)}
                      </View>
                      {on ? <View style={[local.themeTick, { top: 8, right: 8 }]}><Ionicons name="checkmark" size={12} color="#FFFFFF" /></View> : null}
                    </View>
                    <Text style={[local.themeLabel, on && { color: colors.pinkDeep }]}>{t.label}{on ? ' (on)' : ''}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <SettingRow icon="moon-outline" title="Dark mode"
            right={<Switch value={!!prefs.dark} onValueChange={(v) => restartFor({ dark: v }, v ? 'Turn on dark mode?' : 'Turn off dark mode?')} trackColor={{ false: colors.lineStrong, true: colors.pink }} thumbColor="#FFFFFF" />} />
          <SettingRow icon="time-outline" title="24-hour time" last
            right={<Switch value={!!prefs.h24} onValueChange={toggle24} trackColor={{ false: colors.lineStrong, true: colors.pink }} thumbColor="#FFFFFF" />} />
        </View>

        {/* ---------------------------------------------------------- sounds */}
        <SectionTitle>Sounds</SectionTitle>
        <View style={local.panel}>
          <SettingRow icon="musical-notes-outline" title="Reminder sound" onPress={() => setSoundOpen('tone')}
            right={<Text style={local.setValue}>{toneLabel(prefs.tone)}</Text>} />
          <SettingRow icon="alarm-outline" title="Alarm sound" onPress={() => setSoundOpen('alarm')} last
            right={<Text style={local.setValue}>{alarmToneLabel(prefs.alarmTone)}</Text>} />
        </View>
        {inExpoGo() ? <Text style={[s.muted, { marginTop: 8 }]}>In Expo Go your phone's default sound plays. The chosen sounds play in the installed app.</Text> : null}

        {/* ------------------------------------------------- app and account */}
        <SectionTitle>App and account</SectionTitle>
        <View style={local.panel}>
          <SettingRow icon={alerts && !alerts.allowed ? 'notifications-off-outline' : 'notifications-outline'} title="Reminder alerts" onPress={() => setAlertsOpen(true)}
            right={<Text style={[local.setValue, alerts && !alerts.allowed && { color: colors.red }]}>{alerts && !alerts.allowed ? 'Off' : `${scheduled} set`}</Text>} />
          <SettingRow icon="server-outline" title="Server" onPress={() => setServerOpen(true)}
            right={<Text style={[local.setValue, health === false && { color: colors.red }]} numberOfLines={1}>{health === null ? 'Checking' : health === false ? 'Not reachable' : reader}</Text>} />
          {health && health.dev_auth ? (
            <SettingRow icon="flask-outline" title="Load demo data" onPress={loadDemo}
              right={<Text style={local.setValue}>For the demo</Text>} />
          ) : null}
          {authEnabled ? (
            <SettingRow icon="log-out-outline" title="Sign out" onPress={signOut} right={<Text style={local.setValue} numberOfLines={1}>{user && user.email}</Text>} />
          ) : (
            <SettingRow icon="person-circle-outline" title="Dev mode (no sign-in)" right={null} />
          )}
          <TouchableOpacity onPress={() => setDeleteOpen(true)} activeOpacity={0.8} style={local.setRow} accessibilityRole="button" accessibilityLabel="Delete account">
            <Ionicons name="trash-outline" size={22} color={colors.red} />
            <Text style={[local.setTitle, { color: colors.red }]}>Delete account</Text>
          </TouchableOpacity>
        </View>
        {health === false ? <Text style={[s.muted, { marginTop: 8 }]}>Cannot reach {serverUrl()}. Is the server running? Tap Server to change the address.</Text> : null}

        <Text style={[s.muted, local.privacy]}>
          Only your name and photo are shared with your family circle. Your streak, reminders, budget, documents and saved places stay private.
        </Text>
      </ScrollView>
      <AlertsSheet visible={alertsOpen} onClose={() => setAlertsOpen(false)} />
      <ServerSheet visible={serverOpen} onClose={() => setServerOpen(false)}
        onSaved={() => { setHealth(null); api.health().then(setHealth).catch(() => setHealth(false)); reload(); refreshProfile(); }} />
      <SoundSheet kind={soundOpen} value={soundOpen === 'alarm' ? prefs.alarmTone : prefs.tone} onClose={() => setSoundOpen(null)} onPick={pickSound} />
      <DeleteAccountSheet
        visible={deleteOpen}
        email={authEnabled && user ? user.email : null}
        onClose={() => setDeleteOpen(false)}
        onDeleted={async () => {
          setDeleteOpen(false);
          Alert.alert('Account deleted', 'Your reminders and profile have been removed.');
          if (authEnabled) await signOut();
          else { await reload(); refreshProfile(); navigation.navigate('Home'); }
        }}
      />
      <PhoneSheet visible={phoneOpen} onClose={() => setPhoneOpen(false)}
        onDone={() => { setPhoneOpen(false); refreshProfile(); Alert.alert('WhatsApp connected', 'Your reminders will also come to WhatsApp.'); }} />
    </Screen>
  );
}

const local = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: BOTTOM_SPACE },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  barTitle: { flex: 1, textAlign: 'center', fontFamily: fonts.serif, fontSize: fonts.serif ? 20 : 18, fontWeight: fonts.serif ? '700' : '800', color: colors.ink },
  top: { alignItems: 'center' },
  camBadge: { position: 'absolute', right: 0, bottom: 2, width: 34, height: 34, borderRadius: 17, backgroundColor: colors.inverse, borderWidth: 3, borderColor: colors.paper, alignItems: 'center', justifyContent: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  name: { fontFamily: fonts.serif, fontSize: 26, fontWeight: fonts.serif ? '700' : '800', color: colors.ink },
  nameEdit: { flexDirection: 'row', alignItems: 'center', marginTop: 14, alignSelf: 'stretch' },
  nameInput: { flex: 1, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1.5, borderColor: colors.pink, paddingHorizontal: 14, paddingVertical: 10, fontSize: 18, color: colors.ink, textAlign: 'center' },
  nameSave: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  nameCancel: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  sub: { fontSize: 14, color: colors.muted, marginTop: 4 },

  stats: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, backgroundColor: colors.surface, borderRadius: 24, paddingVertical: 16 },
  stat: { flex: 1, alignItems: 'center' },
  statIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  statValue: { fontFamily: fonts.serif, fontSize: 22, fontWeight: '700', color: colors.ink },
  statLabel: { fontSize: 13, color: colors.muted, marginTop: 2 },

  special: { paddingVertical: 14 },
  specialHead: { fontSize: 15, fontWeight: '800', color: colors.ink },
  specialSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  specialRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  specialWrap: { width: '48.5%', alignItems: 'center' },
  mock: { alignSelf: 'stretch', borderRadius: 24, padding: 10, borderWidth: 2.5, borderColor: colors.line },
  mockHero: { height: 34, borderRadius: 17 },
  mockGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 6 },
  mockTile: { width: '48%', height: 26, borderRadius: 13, marginBottom: 5 },
  // Five or more themes: a wrapping grid, three to a row, so nothing runs off the card.
  themes: { flexDirection: 'row', flexWrap: 'wrap', paddingTop: 14, paddingBottom: 4, marginHorizontal: -5 },
  themeWrap: { alignItems: 'center', width: '33.333%', paddingHorizontal: 5, marginBottom: 12 },
  themeCard: { flexDirection: 'row', alignSelf: 'stretch', height: 50, borderRadius: 999, backgroundColor: colors.tintQuiet, borderWidth: 2.5, borderColor: colors.tintQuiet, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.tintQuiet },
  themeTick: { position: 'absolute', top: -5, right: 2, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },
  themeLabel: { fontSize: 13, fontWeight: '700', color: colors.inkSoft, marginTop: 6 },

  panel: { backgroundColor: colors.surface, borderRadius: 28, paddingHorizontal: 18, overflow: 'hidden' },
  setRow: { flexDirection: 'row', alignItems: 'center', minHeight: 58 },
  setDivider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  setTitle: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.ink, marginLeft: 14 },
  outbox: { backgroundColor: colors.surface, borderRadius: 20, padding: 12, marginTop: 10 },
  outHead: { fontSize: 12.5, color: colors.muted, marginBottom: 8, lineHeight: 17 },
  outMsg: { backgroundColor: '#DCF8C6', borderRadius: 14, borderTopLeftRadius: 4, padding: 10, marginBottom: 6, alignSelf: 'flex-start', maxWidth: '92%' },
  outText: { fontSize: 14, color: '#111B21', lineHeight: 19 },
  outMeta: { fontSize: 11, color: '#667781', marginTop: 4, textAlign: 'right' },
  setValue: { fontSize: 14, color: colors.muted, maxWidth: 160 },

  privacy: { textAlign: 'center', marginTop: 20, paddingHorizontal: 10 },
});
