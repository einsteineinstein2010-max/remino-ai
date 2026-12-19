import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api';
import { nextAlertText } from '../notifications';
import VoiceSheet from '../VoiceSheet';
import Review, { toRows } from '../Review';
import ReminderForm from '../ReminderForm';
import { BOTTOM_SPACE, Card, Header, Logo, Panel, MenuRow, Pill, Screen, SectionTitle, TopBar, s } from '../components';
import { cardTones, colors, fonts, hero } from '../theme';
import ScanScreen from './ScanScreen';
import RoutineScreen from './RoutineScreen';
import FoodScanScreen from './FoodScanScreen';

const EXAMPLES = ['Dentist tomorrow 5pm', 'Pay EB bill on Friday', 'Bike service in 2 weeks', 'Return the shoes in 3 days'];

// Ways to scan: [mode, title, hint, icon]
const TILES = [
  ['scan', 'Document', 'Bill, timetable, notice', 'document-text-outline'],
  ['food', 'Food label', 'Barcode, then the date', 'nutrition-outline'],
  ['upload', 'Upload', 'A PDF or a photo', 'cloud-upload-outline'],
];

/** Typed reminder. The mic in the box pops up a listening sheet and fills the box with what you said. */
function TextAdd({ onBack, initialReply }) {
  const [text, setText] = useState('');
  const [reply, setReply] = useState(initialReply || null); // Remino's answer to small talk ("Hi")
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [spoken, setSpoken] = useState(false);

  const send = async (value) => {
    const t = (typeof value === 'string' ? value : text).trim();
    if (t.length < 2) return;
    setBusy(true);
    try {
      const res = await api.extractText(t);
      setSpoken(false);
      if (res.reply && !(res.candidates || []).length) {
        // "Hi", "thanks", "who are you": answer it, keep the page open for the real reminder.
        setReply(res.reply);
        setText('');
        return;
      }
      setReply(null);
      setReview({ rows: toRows(res.candidates), warnings: res.warnings });
    } catch (e) {
      Alert.alert('Could not understand that', e.message);
    } finally {
      setBusy(false);
    }
  };

  const heard = (res) => {
    if (res.reply && !(res.candidates || []).length) { setReply(res.reply); setText(''); return; }
    setText(res.transcript || '');
    setSpoken(true);
    setReview({ rows: toRows(res.candidates), warnings: res.warnings });
  };

  if (review) {
    return (
      <Review
        title="Is this right?"
        initial={review.rows}
        warnings={review.warnings}
        source={spoken ? 'voice' : 'text'}
        blank={{ title: text.trim(), category: 'task' }}
        onCancel={() => setReview(null)}
        onSaved={onBack}
      />
    );
  }

  return (
    <Screen>
      <TopBar title="Type a reminder" onBack={onBack} />
      <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
        <Text style={local.lead}>Write it the way you would say it, or tap the microphone and say it. Remino works out the date and time.</Text>
        <Card>
          <TextInput
            style={local.bigInput}
            value={text}
            onChangeText={setText}
            placeholder="Dentist tomorrow at 5 pm"
            placeholderTextColor={colors.faint}
            multiline
            autoFocus
          />
          <View style={local.inputActions}>
            <TouchableOpacity onPress={() => { Keyboard.dismiss(); setVoiceOpen(true); }} style={local.micBtn} accessibilityRole="button" accessibilityLabel="Say a reminder">
              <Ionicons name="mic" size={22} color={colors.pinkDeep} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => send()} disabled={busy} style={[local.sendBtn, busy && { opacity: 0.5 }]} accessibilityRole="button" accessibilityLabel="Read my reminder">
              {busy ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="arrow-forward" size={22} color="#FFFFFF" />}
            </TouchableOpacity>
          </View>
        </Card>
        {reply ? (
          <View style={local.reply}>
            <Logo size={34} style={{ borderRadius: 17 }} />
            <View style={local.replyBubble}>
              <Text style={local.replyName}>Remino AI</Text>
              <Text style={local.replyText}>{reply}</Text>
            </View>
          </View>
        ) : null}
        <Text style={[s.fieldLabel, { marginTop: 8 }]}>Try</Text>
        <View style={s.quickRow}>
          {EXAMPLES.map((e) => <Pill key={e} small label={e} onPress={() => { setText(e); send(e); }} />)}
        </View>
      </ScrollView>
      <VoiceSheet visible={voiceOpen} onClose={() => setVoiceOpen(false)} onResult={heard} />
    </Screen>
  );
}

function FormPage({ title, withPlace, onBack }) {
  return (
    <Screen>
      <TopBar title={title} onBack={onBack} />
      <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
        <Card>
          <ReminderForm
            withPlace={withPlace}
            titlePlaceholder={withPlace ? 'Buy milk' : 'Pay college fees'}
            onSaved={(created) => {
              const alert = nextAlertText([created]);
              Alert.alert('Saved', withPlace && !(created && created.due_at)
                ? 'Remino will remind you at that place while the app is open.'
                : `Added to your timeline. ${alert}`.trim());
              onBack();
            }}
          />
        </Card>
      </ScrollView>
    </Screen>
  );
}

export default function CreateScreen({ route, navigation }) {
  const [mode, setMode] = useState(null);
  const [voiceOpen, setVoiceOpen] = useState(false); // the "Speak to Remino" pop-up
  const [spoken, setSpoken] = useState(null); // what Remino wrote down: { text, rows, warnings }
  const [hello, setHello] = useState(null); // Remino's reply when what was said was small talk

  // Other tabs can open a flow directly: navigate('Create', { mode: 'food' }). mode 'speak' pops up the microphone.
  useFocusEffect(useCallback(() => {
    const m = route && route.params && route.params.mode;
    if (m) {
      if (m === 'speak') setVoiceOpen(true); else setMode(m);
      navigation.setParams({ mode: undefined });
    }
  }, [route, navigation]));

  const back = () => setMode(null);

  if (mode === 'routine') return <RoutineScreen onBack={back} />;
  if (mode === 'scan') return <ScanScreen onBack={back} />;
  if (mode === 'upload') return <ScanScreen upload onBack={back} />;
  if (mode === 'warranty') return <ScanScreen warranty onBack={back} />;
  if (mode === 'food') return <FoodScanScreen onBack={back} />;
  if (mode === 'text') return <TextAdd onBack={() => { setHello(null); back(); }} initialReply={hello} />;
  if (spoken) {
    return (
      <Review
        title="Is this right?"
        initial={spoken.rows}
        warnings={spoken.warnings}
        source="voice"
        blank={{ title: spoken.text, category: 'task' }}
        onCancel={() => setSpoken(null)}
        onSaved={() => setSpoken(null)}
      />
    );
  }
  if (mode === 'form') return <FormPage title="Add a reminder" onBack={back} />;
  if (mode === 'place') return <FormPage title="Remind me at a place" withPlace onBack={back} />;

  return (
    <Screen>
      <ScrollView contentContainerStyle={local.content}>
        <Header flush title="Create" subtitle="Scan it, say it or type it. You always check before anything is saved." />

        {/* Type or speak: the quickest way, so it comes first. */}
        <View style={local.hero}>
          <LinearGradient colors={hero.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Text style={local.heroTitle}>What should Remino remember?</Text>
          <View style={local.askBar}>
            <TouchableOpacity activeOpacity={0.9} onPress={() => setMode('text')} style={local.askTap} accessibilityRole="button" accessibilityLabel="Type a reminder">
              <View style={local.askIcon}><Ionicons name="sparkles" size={20} color={colors.pinkDeep} /></View>
              <Text style={local.askText}>Type a reminder...</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setVoiceOpen(true)} style={local.askMic} accessibilityRole="button" accessibilityLabel="Say a reminder">
              <Ionicons name="mic" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <Text style={local.heroHint}>For example: Pay EB bill on Friday</Text>
        </View>

        <SectionTitle>Scan</SectionTitle>
        <View style={local.grid}>
          {TILES.map(([key, title, hint, icon]) => (
            <TouchableOpacity key={key} activeOpacity={0.85} onPress={() => setMode(key)} style={local.tile} accessibilityRole="button" accessibilityLabel={`${title}: ${hint}`}>
              <View style={local.tileIcon}><Ionicons name={icon} size={22} color={colors.pinkDeep} /></View>
              <Text style={local.tileTitle} numberOfLines={1}>{title}</Text>
              <Text style={local.tileHint} numberOfLines={2}>{hint}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <SectionTitle>Add by hand</SectionTitle>
        <Panel inset={76}>
          <MenuRow icon="create-outline" title="Task, bill or event" hint="Pick a category and a date" onPress={() => setMode('form')} />
          <MenuRow icon="flame-outline" title="Routine" hint="Set hours and days, build a streak" tone={colors.amberSoft} iconColor="#C77700" onPress={() => setMode('routine')} />
          <MenuRow icon="wallet-outline" title="Money you spent" hint="Scan a shop bill or type it, for your budget" onPress={() => navigation.navigate('MyLife', { section: 'budget' })} />
          <MenuRow icon="card-outline" title="Subscription or free trial" hint="Netflix, mobile plan, a 7-day trial" onPress={() => navigation.navigate('MyLife', { section: 'subscriptions' })} />
          <MenuRow icon="location-outline" title="Reminder at a place" hint="When you reach home, college or a shop" onPress={() => setMode('place')} />
        </Panel>
      </ScrollView>
      <VoiceSheet
        visible={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        onResult={(res) => {
          if (res.reply && !(res.candidates || []).length) { setHello(res.reply); setMode('text'); return; }
          setSpoken({ text: res.transcript || '', rows: toRows(res.candidates), warnings: res.warnings });
        }}
      />
    </Screen>
  );
}

const local = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: BOTTOM_SPACE },
  lead: { fontSize: 15, color: colors.muted, lineHeight: 21, textAlign: 'center', marginBottom: 14 },
  hero: { borderRadius: 28, padding: 18, overflow: 'hidden', marginTop: 4 },
  heroTitle: { fontFamily: fonts.serif, fontSize: 20, fontWeight: fonts.serif ? '700' : '800', color: hero.fg, marginBottom: 14, marginLeft: 2 },
  heroHint: { fontSize: 13, color: hero.fgSoft, marginTop: 10, marginLeft: 4 },
  askBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 999, padding: 6 },
  askTap: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  askIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center' },
  askText: { flex: 1, fontSize: 16, color: colors.muted, marginLeft: 12 },
  askMic: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', justifyContent: 'space-between' },
  tile: { width: '31.5%', backgroundColor: colors.surface, borderRadius: 22, paddingVertical: 14, paddingHorizontal: 12 },
  tileIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  tileTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  tileHint: { fontSize: 12, color: colors.muted, marginTop: 3, lineHeight: 16 },
  reply: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 4, marginBottom: 8 },
  replyBubble: { flex: 1, marginLeft: 10, backgroundColor: colors.surface, borderRadius: 20, borderTopLeftRadius: 6, padding: 14 },
  replyName: { fontSize: 13, fontWeight: '800', color: colors.pinkDeep, marginBottom: 4 },
  replyText: { fontSize: 15.5, color: colors.ink, lineHeight: 22 },
  bigInput: { fontFamily: fonts.serif, fontSize: 20, color: colors.ink, minHeight: 130, textAlignVertical: 'top', paddingBottom: 58 },
  inputActions: { position: 'absolute', right: 14, bottom: 14, flexDirection: 'row', alignItems: 'center' },
  micBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  sendBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },
});
