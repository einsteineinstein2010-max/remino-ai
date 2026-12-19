import React, { useCallback, useEffect, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../api';
import { useApp } from '../AppContext';
import { authEnabled, useAuth } from '../auth';
import { AskHints, Avatar, BOTTOM_SPACE, Banner, Logo, Panel, PanelLink, Pill, ReminderCard, Screen, SectionTitle, dayDiff, fmtTime } from '../components';
import BudgetCard from '../BudgetCard';
import NotificationBell from '../NotificationBell';
import LifeScoreCard from '../LifeScoreCard';
import RadarPredictions from '../RadarPredictions';
import PhoneSheet, { PENDING_PHONE_KEY } from '../PhoneSheet';
import VoiceSheet from '../VoiceSheet';
import FamilyChat from '../FamilyChat';
import { allowAlerts } from '../notifications';
import { rupeesShort } from '../money';
import { bentoTiles, colors, fonts, hero, themeFlags } from '../theme';

const SUGGESTIONS = ["Today's tasks", 'What am I forgetting?', 'Which food is expiring?', 'When does my warranty end?'];
// The Remino AI chat opened from Home works without a family circle ("me" on the server).
const AI_HOME = { id: 'me', name: 'Remino AI' };
const UPCOMING = ['bill', 'subscription', 'event', 'appointment', 'exam', 'travel', 'health', 'vehicle', 'document', 'renewal'];
const COLLAPSED_KEY = 'remino.home.collapsed.v1';
const TODAY_MAX = 5;
const COMING_MAX = 3;
const FOOD_MAX = 3;

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** One plain sentence about the day, built from saved records only. */
function briefing(radar, todays) {
  const overdue = radar.filter((i) => i.urgency === 'overdue').length;
  const parts = [];
  if (todays.length) {
    const next = todays.find((r) => new Date(r.due_at).getTime() >= Date.now()) || todays[0];
    const d = new Date(next.due_at);
    const timed = d.getHours() !== 0 || d.getMinutes() !== 0; // dates without a time are saved at 00:00
    parts.push(`${todays.length} ${todays.length === 1 ? 'thing' : 'things'} today. Next: ${next.title}${timed ? ` at ${fmtTime(next.due_at)}` : ''}.`);
  } else {
    parts.push('Nothing is due today.');
  }
  if (overdue) parts.push(`${overdue} overdue ${overdue === 1 ? 'item needs' : 'items need'} you.`);
  return parts.join(' ');
}

const soonest = (a, b) => new Date(a.due_at) - new Date(b.due_at);

/** Special themes: four coloured number tiles under the main card (like a stats board). */
function NumberTiles({ items }) {
  return (
    <View style={local.tiles}>
      {items.map(([label, value, sub, icon, onPress], i) => {
        const t = bentoTiles[i % bentoTiles.length];
        return (
          <TouchableOpacity key={label} onPress={onPress} activeOpacity={0.85} style={[local.tile, { backgroundColor: t.bg }]} accessibilityRole="button" accessibilityLabel={`${label}: ${value}. ${sub}`}>
            <View style={[local.tileDeco, { backgroundColor: t.fg }]} />
            <View style={local.tileTop}>
              <Text style={[local.tileLabel, { color: t.fg }]}>{label}</Text>
              <Ionicons name={icon} size={18} color={t.fg} />
            </View>
            <Text style={[local.tileValue, { color: t.fg }]}>{value}</Text>
            <Text style={[local.tileSub, { color: t.fg }]} numberOfLines={1}>{sub}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export default function HomeScreen({ navigation }) {
  const { reminders, reload, loading, error, profile, refreshProfile, alerts, checkAlerts, budget, loadBudget } = useApp();
  const { user } = useAuth();
  // A number typed at sign-up is checked here with a WhatsApp code.
  const [phoneFor, setPhoneFor] = useState(null);
  useEffect(() => {
    AsyncStorage.getItem(PENDING_PHONE_KEY).then((v) => { if (v) setPhoneFor(v); }).catch(() => {});
  }, []);
  const [radar, setRadar] = useState([]);
  const [score, setScore] = useState(null);
  const [predictions, setPredictions] = useState([]);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [asking, setAsking] = useState(false);

  // Folded sections are remembered on this phone.
  const [folded, setFolded] = useState([]);
  useEffect(() => {
    AsyncStorage.getItem(COLLAPSED_KEY).then((v) => { if (v) setFolded(JSON.parse(v)); }).catch(() => {});
  }, []);
  const isFolded = (k) => folded.includes(k);
  const fold = (k) => {
    const next = isFolded(k) ? folded.filter((x) => x !== k) : [...folded, k];
    setFolded(next);
    AsyncStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)).catch(() => {});
  };

  const load = useCallback(async () => {
    try { setRadar(await api.radar()); } catch {}
    api.score().then(setScore).catch(() => {});
    api.suggestions().then(setPredictions).catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const refresh = async () => { await Promise.all([reload(), loadBudget()]); await load(); };
  const markDone = async (r) => { await api.updateReminder(r.id, { status: 'done' }); refresh(); };

  const [askVoice, setAskVoice] = useState(false); // the mic on Ask Remino
  const [aiChat, setAiChat] = useState(false);      // the Remino AI chat (v0.25)
  const ask = async (q) => {
    const text = (typeof q === 'string' ? q : question).trim();
    if (!text) return;
    setQuestion(text);
    setAsking(true);
    try { setAnswer(await api.ask(text)); } catch (e) { setAnswer({ answer: e.message, items: [] }); } finally { setAsking(false); }
  };

  // ------------------------------------------------------------ what goes where
  // Every reminder shows once on Home: in Today, else in Coming up or Food expiring.
  const pending = reminders.filter((r) => r.status === 'pending' && r.due_at && !r.recurrence);
  const todays = pending.filter((r) => dayDiff(r.due_at) === 0).sort(soonest);
  const urgent = radar.filter((i) => i.urgency === 'overdue' || i.urgency === 'today');
  const urgentIds = new Set(urgent.map((i) => i.reminder.id));
  const priorities = urgent.slice(0, TODAY_MAX);
  const coming = pending
    .filter((r) => UPCOMING.includes(r.category) && !urgentIds.has(r.id) && dayDiff(r.due_at) >= 0 && dayDiff(r.due_at) <= 30)
    .sort(soonest);
  const food = pending
    .filter((r) => r.category === 'food_expiry' && !urgentIds.has(r.id) && dayDiff(r.due_at) >= 0 && dayDiff(r.due_at) <= 7)
    .sort(soonest);
  const shownComing = coming.slice(0, COMING_MAX);
  const shownFood = food.slice(0, FOOD_MAX);

  // A Radar note about an item already listed here moves onto that item's row instead of repeating it.
  const listed = new Set([...priorities.map((i) => i.reminder.id), ...shownComing.map((r) => r.id), ...shownFood.map((r) => r.id)]);
  const tips = {};
  const radarItems = predictions.filter((sg) => {
    if (!sg.suggested && sg.reminder_id && listed.has(sg.reminder_id)) { tips[sg.reminder_id] = sg.detail; return false; }
    return true;
  });

  // Short counts that point to a My Life section.
  const cover = pending.filter((r) => ['warranty', 'return'].includes(r.category) && dayDiff(r.due_at) >= 0 && dayDiff(r.due_at) <= 60).length;
  const places = reminders.filter((r) => r.status === 'pending' && r.place).length;
  const glance = [
    cover ? ['shield-checkmark-outline', `${cover} warranty or return ${cover === 1 ? 'window ends' : 'windows end'} within 60 days`, 'warranty'] : null,
    places ? ['location-outline', `${places} ${places === 1 ? 'reminder waits' : 'reminders wait'} for you at a place`, 'places'] : null,
  ].filter(Boolean);
  const openLife = (section) => navigation.navigate('MyLife', { section });

  const name = (profile && profile.display_name) || (authEnabled && user && user.email ? user.email.split('@')[0] : null);
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={local.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.pink} />}
      >
        <View style={local.topRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <Logo size={40} style={{ marginRight: 10 }} />
            <View style={{ flex: 1 }}>
              <Text style={local.brand} numberOfLines={1}>Remino AI</Text>
              <Text style={local.date} numberOfLines={1}>{today}</Text>
            </View>
          </View>
          <NotificationBell />
          <TouchableOpacity onPress={() => navigation.navigate('Profile')} accessibilityRole="button" accessibilityLabel="Profile and settings">
            <Avatar name={name || 'R'} photo={profile && profile.photo} size={44} color={colors.pink} />
          </TouchableOpacity>
        </View>

        {/* ---------------------------------------------- the day, in one card */}
        <View style={local.hero}>
          <LinearGradient colors={hero.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Text style={local.hello}>{greeting()}{name ? `, ${name}` : ''}</Text>
          <Text style={local.brief}>{briefing(radar, todays)}</Text>
          {score ? (
            <>
              <View style={local.heroRule} />
              <LifeScoreCard data={score} />
            </>
          ) : null}
        </View>

        {themeFlags.bento ? (
          <NumberTiles items={[
            ['Today', todays.length, todays.length === 1 ? 'thing due' : 'things due', 'sunny-outline', () => navigation.navigate('Timeline')],
            ['Overdue', urgent.length - urgent.filter((i) => i.urgency === 'today').length, 'needs you', 'alert-circle-outline', () => navigation.navigate('Timeline')],
            ['Coming up', coming.length, 'next 30 days', 'calendar-outline', () => navigation.navigate('Timeline')],
            budget && budget.monthly_limit
              ? ['Budget', rupeesShort(Math.abs(budget.left)), budget.status === 'over' ? 'over budget' : `left, ${budget.pct}% used`, 'wallet-outline', () => openLife('budget')]
              : ['Budget', budget ? rupeesShort(budget.spent) : '₹0', 'spent, set a limit', 'wallet-outline', () => openLife('budget')],
          ]} />
        ) : (
          <BudgetCard budget={budget} onPress={() => openLife('budget')} />
        )}

        {error ? <View style={{ marginTop: 14 }}><Banner text={error} /></View> : null}

        {/* Without permission the phone stays silent, so say so where it will be seen. */}
        {alerts && !alerts.allowed ? (
          <TouchableOpacity onPress={async () => { await allowAlerts(); checkAlerts(); }} activeOpacity={0.85} style={local.alertOff} accessibilityRole="button" accessibilityLabel="Phone alerts are off. Turn them on">
            <View style={local.alertOffIcon}><Ionicons name="notifications-off" size={18} color={colors.red} /></View>
            <View style={{ flex: 1 }}>
              <Text style={local.alertOffTitle}>Phone alerts are off</Text>
              <Text style={local.alertOffText}>Reminders cannot ring until you turn them on.</Text>
            </View>
            <Text style={local.alertOffBtn}>Turn on</Text>
          </TouchableOpacity>
        ) : null}

        {/* ------------------------------------------------------------ ask */}
        <View style={local.askBar}>
          <View style={local.askIcon}><Ionicons name="sparkles" size={20} color={colors.pinkDeep} /></View>
          <TextInput
            style={local.askInput}
            value={question}
            onChangeText={setQuestion}
            placeholder="Ask Remino AI..."
            placeholderTextColor={colors.muted}
            onSubmitEditing={() => ask()}
            returnKeyType="search"
            accessibilityLabel="Ask Remino AI"
          />
          <TouchableOpacity onPress={() => setAskVoice(true)} disabled={asking} style={local.askMic} accessibilityRole="button" accessibilityLabel="Ask by voice">
            <Ionicons name="mic" size={21} color={colors.pinkDeep} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => ask()} disabled={asking} style={[local.askGo, asking && { opacity: 0.5 }]} accessibilityRole="button" accessibilityLabel="Ask">
            <Ionicons name={asking ? 'hourglass-outline' : 'arrow-forward'} size={20} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={local.bleed} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10 }} keyboardShouldPersistTaps="handled">
          <Pill small label="💬 Chat with Remino AI" onPress={() => setAiChat(true)} />
          {SUGGESTIONS.map((q) => <Pill key={q} small label={q} onPress={() => ask(q)} />)}
        </ScrollView>
        <VoiceSheet visible={askVoice} mode="ask" onClose={() => setAskVoice(false)} onResult={(res) => ask(res.transcript || '')} />
        <FamilyChat visible={aiChat} family={AI_HOME} me={(user && user.uid) || ''} people={[]} peer="remino" onClose={() => setAiChat(false)} />
        {answer ? (
          <View style={local.answer}>
            <View style={local.answerHead}>
              <Text style={local.answerLabel}>Remino</Text>
              <TouchableOpacity onPress={() => { setAnswer(null); setQuestion(''); }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Close the answer">
                <Ionicons name="close" size={20} color={colors.muted} />
              </TouchableOpacity>
            </View>
            <Text style={local.answerText}>{answer.answer}</Text>
            <AskHints hints={answer.hints} onAsk={ask} />
          </View>
        ) : null}

        {/* ----------------------------------------------------------- today */}
        <SectionTitle count={urgent.length || undefined} action={urgent.length ? 'See all' : undefined} onAction={() => navigation.navigate('Timeline')}>Today's priorities</SectionTitle>
        {priorities.length === 0 ? (
          <View style={local.clear}>
            <View style={local.clearIcon}><Ionicons name="sunny-outline" size={20} color={colors.ok} /></View>
            <Text style={local.clearText}>All clear. Nothing is overdue or due today.</Text>
          </View>
        ) : (
          <Panel>
            {priorities.map((i) => (
              <ReminderCard key={i.reminder.id} r={i.reminder} urgency={i.urgency} reason={i.reason} onDone={markDone} tip={tips[i.reminder.id]} />
            ))}
          </Panel>
        )}

        <RadarPredictions
          items={radarItems}
          onAdd={async (r) => { await api.createReminder({ ...r, source: 'manual' }); refresh(); }}
          collapsed={isFolded('radar')}
          onToggle={() => fold('radar')}
        />

        {coming.length ? (
          <>
            <SectionTitle count={coming.length} collapsed={isFolded('coming')} onToggle={() => fold('coming')}>Coming up</SectionTitle>
            {isFolded('coming') ? null : (
              <Panel>
                {shownComing.map((r) => <ReminderCard key={r.id} r={r} onDone={markDone} tip={tips[r.id]} />)}
                {coming.length > COMING_MAX ? <PanelLink text={`${coming.length - COMING_MAX} more in Timeline`} onPress={() => navigation.navigate('Timeline')} /> : null}
              </Panel>
            )}
          </>
        ) : null}

        {food.length ? (
          <>
            <SectionTitle count={food.length} collapsed={isFolded('food')} onToggle={() => fold('food')}>Food expiring this week</SectionTitle>
            {isFolded('food') ? null : (
              <Panel>
                {shownFood.map((r) => <ReminderCard key={r.id} r={r} onDone={markDone} tip={tips[r.id]} />)}
                <PanelLink text="Open Food & Grocery" onPress={() => openLife('food')} />
              </Panel>
            )}
          </>
        ) : null}

        {glance.length ? (
          <>
            <SectionTitle collapsed={isFolded('glance')} onToggle={() => fold('glance')}>At a glance</SectionTitle>
            {isFolded('glance') ? null : (
              <Panel inset={64}>
                {glance.map(([icon, text, section]) => (
                  <TouchableOpacity key={section} onPress={() => openLife(section)} activeOpacity={0.8} style={local.insight} accessibilityRole="button">
                    <View style={local.insightIcon}><Ionicons name={icon} size={18} color={colors.pinkDeep} /></View>
                    <Text style={local.insightText}>{text}</Text>
                    <Ionicons name="chevron-forward" size={18} color={colors.faint} />
                  </TouchableOpacity>
                ))}
              </Panel>
            )}
          </>
        ) : null}
      </ScrollView>
      <PhoneSheet
        visible={!!phoneFor}
        initialPhone={phoneFor || ''}
        onClose={() => setPhoneFor(null)}
        onDone={() => { setPhoneFor(null); refreshProfile(); Alert.alert('WhatsApp connected', 'Your reminders will also come to WhatsApp. You can change this in Profile.'); }}
      />
    </Screen>
  );
}

const local = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: BOTTOM_SPACE },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, marginTop: 4 },
  date: { fontSize: 12.5, fontWeight: '600', color: colors.muted, marginTop: 1 },
  brand: { fontSize: 19, fontWeight: '800', color: colors.pinkDeep, letterSpacing: -0.4 },
  hero: { borderRadius: 28, padding: 20, overflow: 'hidden' },
  hello: { fontFamily: fonts.serif, fontSize: 28, fontWeight: fonts.serif ? '700' : '800', color: hero.fg, letterSpacing: -0.5, lineHeight: 34 },
  brief: { fontSize: 15.5, color: hero.fgSoft, marginTop: 8, lineHeight: 22 },
  heroRule: { height: 1, backgroundColor: hero.line, marginVertical: 16 },
  askBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 999, padding: 6, marginTop: 18 },
  askIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center' },
  askInput: { flex: 1, fontSize: 16, color: colors.ink, paddingVertical: 10, marginLeft: 12 },
  askMic: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  askGo: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },
  bleed: { marginHorizontal: -20 },
  answer: { marginTop: 6, backgroundColor: colors.surface, borderRadius: 22, padding: 16 },
  answerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  answerLabel: { fontFamily: fonts.serif, fontSize: 15, fontWeight: '700', color: colors.pinkDeep },
  answerText: { fontSize: 15, color: colors.ink, lineHeight: 22 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 12 },
  tile: { width: '48.5%', borderRadius: 30, padding: 16, marginBottom: 10, minHeight: 112, overflow: 'hidden' },
  tileDeco: { position: 'absolute', right: -28, top: -32, width: 104, height: 104, borderRadius: 52, opacity: 0.07 },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileLabel: { fontSize: 13, fontWeight: '800', letterSpacing: 0.3 },
  tileValue: { fontSize: 38, fontWeight: '800', letterSpacing: -1, marginTop: 6 },
  tileSub: { fontSize: 12.5, fontWeight: '600', opacity: 0.8 },
  alertOff: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 22, padding: 14, marginTop: 14, borderWidth: 1.5, borderColor: colors.red },
  alertOffIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.redSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  alertOffTitle: { fontSize: 15, fontWeight: '800', color: colors.ink },
  alertOffText: { fontSize: 13, color: colors.muted, marginTop: 2 },
  alertOffBtn: { fontSize: 14, fontWeight: '800', color: colors.red, marginLeft: 8 },
  clear: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 22, paddingVertical: 14, paddingHorizontal: 14 },
  clearIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.okSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  clearText: { flex: 1, fontSize: 15, color: colors.inkSoft, lineHeight: 21 },
  insight: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 14 },
  insightIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  insightText: { flex: 1, fontSize: 15, color: colors.ink, lineHeight: 20 },
});
