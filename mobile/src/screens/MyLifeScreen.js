// The My Life tab: one grouped list of sections (Budget, Bills, Food, Documents, Notes...).
// Each row says what is next in that section; tapping it opens the section.
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api';
import { useApp } from '../AppContext';
import { authEnabled, useAuth } from '../auth';
import { deletePlace, hasPermission, loadPlaces } from '../places';
import { loadDocs } from '../vault';
import { rupees } from '../money';
import ReminderForm from '../ReminderForm';
import {
  Avatar, BOTTOM_SPACE, Banner, Button, Card, Empty, Header, MenuRow, Panel, ReminderCard, Screen, SectionTitle, TopBar, relativeDay } from '../components';
import { LIFE, LIFE_GROUPS, LIFE_INK, LIFE_TONES, bentoTiles, colors, fonts, themeFlags, usesLifeTones } from '../theme';
import SubscriptionsScreen from './SubscriptionsScreen';
import BudgetScreen from './BudgetScreen';
import ScanScreen from './ScanScreen';
import VaultScreen from './VaultScreen';
import HabitsScreen from './HabitsScreen';

const byDate = (a, b) => (a.due_at ? new Date(a.due_at).getTime() : Infinity) - (b.due_at ? new Date(b.due_at).getTime() : Infinity);
const PER_MONTH = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, half_yearly: 1 / 6, yearly: 1 / 12 };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** What one My Life row says: the next item, a count, or (when empty) what the section is for. */
function statusOf(sec, reminders, extra = {}) {
  const live = reminders.filter((r) => r.status === 'pending');
  if (sec.key === 'budget') {
    const b = extra.budget;
    if (!b || !b.monthly_limit) return b && b.spent ? { hint: `${rupees(b.spent)} spent this month, no limit set`, strong: true } : { hint: sec.blurb };
    if (b.status === 'over') return { hint: `${rupees(-b.left)} over this month's budget`, late: true, strong: true };
    return { hint: `${rupees(b.left)} left of ${rupees(b.monthly_limit)}`, color: b.status === 'near' ? colors.amber : null, strong: true };
  }
  if (sec.key === 'habits') {
    const mine = live.filter((r) => r.category === 'habit' && r.recurrence);
    const streak = extra.profile ? extra.profile.streak : 0;
    const parts = [streak ? `${streak}-day streak` : null, mine.slice(0, 2).map((r) => r.title).join(', ') || null].filter(Boolean);
    return parts.length ? { count: mine.length || undefined, hint: parts.join(', '), strong: !!streak } : { hint: sec.blurb };
  }
  if (sec.key === 'documents') {
    const n = extra.docs || 0;
    const next = live.filter((r) => sec.cats.includes(r.category) && r.due_at).sort(byDate)[0];
    const parts = [n ? plural(n, 'document', 'documents') : null, next ? `${next.title}, ${relativeDay(next.due_at).toLowerCase()}` : null].filter(Boolean);
    return parts.length ? { count: n || undefined, hint: parts.join(', ') } : { hint: sec.blurb };
  }
  if (sec.key === 'subscriptions') {
    const subs = live.filter((r) => r.category === 'subscription');
    if (!subs.length) return { hint: sec.blurb };
    const paid = subs.filter((r) => !(r.extra && r.extra.trial));
    const month = paid.reduce((t, r) => t + Number((r.extra && r.extra.amount) || 0) * (PER_MONTH[(r.extra && r.extra.cycle) || 'monthly'] || 1), 0);
    const trials = subs.length - paid.length;
    return {
      count: subs.length,
      hint: [month ? `₹${Math.round(month).toLocaleString('en-IN')} a month` : plural(paid.length, 'active', 'active'), trials ? plural(trials, 'free trial', 'free trials') : null].filter(Boolean).join(', '),
    };
  }
  if (sec.key === 'places') {
    const waiting = live.filter((r) => r.place);
    if (!waiting.length) return { hint: sec.blurb };
    return { count: waiting.length, hint: `${waiting[0].title} at ${waiting[0].place.name}` };
  }
  if (sec.key === 'memory') {
    const notes = reminders.filter((r) => r.category === 'memory' && r.status !== 'dismissed');
    return notes.length ? { count: notes.length, hint: notes.slice(0, 2).map((r) => r.title).join(', ') } : { hint: sec.blurb };
  }
  const dated = live.filter((r) => sec.cats.includes(r.category) && r.due_at).sort(byDate);
  if (dated.length) {
    const next = dated[0];
    const late = new Date(next.due_at).getTime() < new Date().setHours(0, 0, 0, 0);
    return { count: dated.length, hint: `${next.title}, ${relativeDay(next.due_at).toLowerCase()}`, late };
  }
  const list = live.filter((r) => sec.cats.includes(r.category));
  if (list.length) return { count: list.length, hint: sec.key === 'food' ? `${plural(list.length, 'thing', 'things')} on your shopping list` : sec.blurb };
  return { hint: sec.blurb };
}

function LifeRow({ sec, status, onPress }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={local.lifeRow} accessibilityRole="button"
      accessibilityLabel={`${sec.title}. ${status.count ? `${status.count}. ` : ''}${status.hint}`}>
      <View style={local.lifeIcon}><Ionicons name={sec.icon} size={21} color={colors.pinkDeep} /></View>
      <View style={{ flex: 1 }}>
        <Text style={local.lifeTitle}>{sec.title}</Text>
        <Text style={[local.lifeHint, !status.count && !status.strong && { color: colors.faint }, status.color && { color: status.color }, status.late && { color: colors.red }]} numberOfLines={1}>{status.hint}</Text>
      </View>
      {status.count ? <View style={local.badge}><Text style={local.badgeText}>{status.count}</Text></View> : null}
      <Ionicons name="chevron-forward" size={18} color={colors.faint} />
    </TouchableOpacity>
  );
}

/**
 * Special themes: each section is a coloured tile with a big count.
 * A group with an odd number of sections ends in a `wide` tile that fills the row, so no tile sits alone with a gap beside it.
 */
function LifeTile({ sec, status, tone, onPress, wide }) {
  const label = `${sec.title}. ${status.count ? `${status.count}. ` : ''}${status.hint}`;
  const icon = (
    <View style={local.lifeTileIcon}>
      <View style={[StyleSheet.absoluteFill, { borderRadius: 22, backgroundColor: tone.fg, opacity: 0.13 }]} />
      <Ionicons name={sec.icon} size={21} color={tone.fg} />
    </View>
  );
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={[local.lifeTile, wide && local.lifeTileWide, { backgroundColor: tone.bg }]} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[local.lifeTileDeco, { backgroundColor: tone.fg }]} />
      {wide ? (
        <View style={local.lifeTileRow}>
          {icon}
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={[local.lifeTileTitle, { color: tone.fg }]} numberOfLines={1}>{sec.title}</Text>
            <Text style={[local.lifeTileHint, { color: tone.fg }]} numberOfLines={2}>{status.hint}</Text>
          </View>
          {status.count ? <Text style={[local.lifeTileCount, { color: tone.fg, marginLeft: 10 }]}>{status.count}</Text> : null}
        </View>
      ) : (
        <>
          <View style={local.lifeTileTop}>
            {icon}
            <Text style={[local.lifeTileCount, { color: tone.fg }]}>{status.count || ''}</Text>
          </View>
          <Text style={[local.lifeTileTitle, { color: tone.fg }]} numberOfLines={2}>{sec.title}</Text>
          <Text style={[local.lifeTileHint, { color: tone.fg }]} numberOfLines={2}>{status.hint}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

/** Remino theme: each section is a full-width card in its own colour (like the Stitch design). */
function LifeCard({ sec, status, onPress }) {
  const bg = LIFE_TONES[sec.key] || colors.tint;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.88} style={[local.lifeCard, { backgroundColor: bg }]} accessibilityRole="button"
      accessibilityLabel={`${sec.title}. ${status.count ? `${status.count}. ` : ''}${status.hint}`}>
      <View style={local.lifeCardTop}>
        <View style={local.lifeCardIcon}><Ionicons name={sec.icon} size={20} color={LIFE_INK} /></View>
        <Text style={local.lifeCardTitle} numberOfLines={1}>{sec.title}</Text>
        <View style={local.lifeCardGo}><Ionicons name="arrow-forward" size={18} color={LIFE_INK} /></View>
      </View>
      {status.count ? <Text style={local.lifeCardCount}>{status.count}</Text> : null}
      <Text style={[local.lifeCardHint, status.late && { color: '#B3261E', fontWeight: '800' }]} numberOfLines={2}>{status.hint}</Text>
    </TouchableOpacity>
  );
}

export default function MyLifeScreen({ route, navigation }) {
  const { reminders, profile, budget } = useApp();
  const { user } = useAuth();
  const [open, setOpen] = useState(null);
  const [docs, setDocs] = useState(0);
  useFocusEffect(useCallback(() => { loadDocs().then((d) => setDocs(d.length)); }, [open]));
  const extra = { budget, docs, profile };

  // Other tabs open a section directly: navigate('MyLife', { section: 'food' }).
  useFocusEffect(useCallback(() => {
    const sec = route && route.params && route.params.section;
    if (sec) {
      setOpen(sec);
      navigation.setParams({ section: undefined });
    }
  }, [route, navigation]));

  // Tapping the My Life tab again goes back to the list.
  useEffect(() => {
    if (!navigation.addListener) return undefined;
    return navigation.addListener('tabPress', () => setOpen(null));
  }, [navigation]);

  const back = () => setOpen(null);
  const sec = LIFE.find((x) => x.key === open);
  if (open === 'subscriptions') return <SubscriptionsScreen onBack={back} />;
  if (open === 'places') return <Places onBack={back} />;
  if (open === 'budget') return <BudgetScreen onBack={back} />;
  if (open === 'documents') return <VaultScreen onBack={back} />;
  if (open === 'habits') return <HabitsScreen onBack={back} />;
  if (sec && !sec.special) return <Section sec={sec} onBack={back} navigation={navigation} />;

  const name = (profile && profile.display_name) || (authEnabled && user && user.email ? user.email.split('@')[0] : 'R');
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: BOTTOM_SPACE }}>
        <Header
          title="My Life Hub"
          subtitle="All your life admin, documents, money and routines in one place."
          right={(
            <TouchableOpacity onPress={() => navigation.navigate('Profile')} accessibilityRole="button" accessibilityLabel="Profile and settings">
              <Avatar name={name} photo={profile && profile.photo} size={44} color={colors.pink} />
            </TouchableOpacity>
          )}
        />
        <View style={local.hub}>
          {LIFE_GROUPS.map(([g, label], gi) => (
            <View key={g}>
              <Text style={[local.group, gi === 0 && { marginTop: 4 }]}>{label}</Text>
              {usesLifeTones ? (
                LIFE.filter((x) => x.group === g).map((x) => (
                  <LifeCard key={x.key} sec={x} status={statusOf(x, reminders, extra)} onPress={() => setOpen(x.key)} />
                ))
              ) : themeFlags.bento ? (
                <View style={local.lifeGrid}>
                  {LIFE.filter((x) => x.group === g).map((x, i, all) => (
                    <LifeTile key={x.key} sec={x} status={statusOf(x, reminders, extra)} tone={bentoTiles[LIFE.indexOf(x) % bentoTiles.length]}
                      wide={all.length % 2 === 1 && i === all.length - 1} onPress={() => setOpen(x.key)} />
                  ))}
                </View>
              ) : (
                <Panel inset={70}>
                  {LIFE.filter((x) => x.group === g).map((x) => (
                    <LifeRow key={x.key} sec={x} status={statusOf(x, reminders, extra)} onPress={() => setOpen(x.key)} />
                  ))}
                </Panel>
              )}
            </View>
          ))}
        </View>
      </ScrollView>
    </Screen>
  );
}

/** Shopping list and Notes: no dates, tick or remove. */
function NoteRow({ r, onToggle, onDelete }) {
  const done = r.status === 'done';
  const note = r.extra && r.extra.note;
  return (
    <View style={local.noteRow}>
      {onToggle ? (
        <TouchableOpacity onPress={() => onToggle(r)} style={[local.box, done && { backgroundColor: colors.ok, borderColor: colors.ok }]} accessibilityRole="checkbox" accessibilityState={{ checked: done }}>
          {done ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
        </TouchableOpacity>
      ) : (
        <View style={local.noteIcon}><Ionicons name="reader" size={16} color={colors.pinkDeep} /></View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={[local.noteTitle, done && { textDecorationLine: 'line-through', color: colors.muted }]}>{r.title}</Text>
        {note ? <Text style={local.noteText}>{note}</Text> : null}
      </View>
      <TouchableOpacity onPress={() => onDelete(r)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={`Remove ${r.title}`}>
        <Ionicons name="close" size={20} color={colors.faint} />
      </TouchableOpacity>
    </View>
  );
}

export function Section({ sec, onBack, navigation }) {
  const { reminders, reload } = useApp();
  const [adding, setAdding] = useState(false);
  const [scan, setScan] = useState(null); // 'camera' | 'photo' | 'pdf'
  const mine = reminders.filter((r) => sec.cats.includes(r.category) && r.status !== 'dismissed');
  const dated = mine.filter((r) => r.category !== 'grocery' && r.category !== 'memory');
  const open = dated.filter((r) => r.status !== 'done').sort(byDate);
  const done = dated.filter((r) => r.status === 'done');
  const list = mine.filter((r) => r.category === 'grocery' || r.category === 'memory');
  const monthly = sec.monthly ? open.filter((r) => r.extra && r.extra.amount).reduce((t, r) => t + Number(r.extra.amount || 0), 0) : 0;

  const complete = async (r) => { try { await api.updateReminder(r.id, { status: 'done' }); reload(); } catch (e) { Alert.alert('Error', e.message); } };
  const toggle = async (r) => { try { await api.updateReminder(r.id, { status: r.status === 'done' ? 'pending' : 'done' }); reload(); } catch (e) { Alert.alert('Error', e.message); } };
  const remove = (r) => Alert.alert('Remove this?', r.title, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: async () => { try { await api.deleteReminder(r.id); reload(); } catch (e) { Alert.alert('Error', e.message); } } },
  ]);

  if (scan) {
    return <ScanScreen bill={sec.scan === 'bill'} warranty={sec.scan === 'warranty'} start={scan} onBack={() => { setScan(null); reload(); }} />;
  }
  const uploadPick = () => Alert.alert('Upload', 'A photo from your gallery, or a PDF.', [
    { text: 'Cancel', style: 'cancel' }, { text: 'PDF', onPress: () => setScan('pdf') }, { text: 'Photo', onPress: () => setScan('photo') },
  ]);

  return (
    <Screen>
      <TopBar title={sec.title} onBack={onBack} right={<View style={{ width: 46 }} />} />
      <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
        <Text style={local.lead}>{sec.blurb}</Text>
        {sec.key === 'food' ? (
          <Button icon="barcode-outline" title="Scan a food label" onPress={() => navigation.navigate('Create', { mode: 'food' })} />
        ) : null}
        {sec.scan ? (
          <View style={local.scanCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
              <View style={local.scanIcon}><Ionicons name="scan" size={20} color="#FFFFFF" /></View>
              <Text style={local.scanText}>
                {sec.scan === 'bill' ? 'Scan a bill: Remino reads the amount and due date.' : 'Scan the purchase bill or warranty card: Remino works out when the cover ends.'}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <TouchableOpacity onPress={() => setScan('camera')} activeOpacity={0.85} style={[local.scanBtn, { backgroundColor: colors.pink }]} accessibilityRole="button" accessibilityLabel="Take a photo">
                <Ionicons name="camera" size={19} color="#FFFFFF" />
                <Text style={[local.scanBtnText, { color: '#FFFFFF' }]}>Take a photo</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={uploadPick} activeOpacity={0.85} style={local.scanBtn} accessibilityRole="button" accessibilityLabel="Upload a photo or PDF">
                <Ionicons name="cloud-upload-outline" size={19} color={colors.pinkDeep} />
                <Text style={local.scanBtnText}>Upload</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
        {monthly ? <Text style={local.total}>₹{monthly.toLocaleString('en-IN')} still to pay in saved bills</Text> : null}

        {adding ? (
          <Card style={{ marginTop: 8 }}>
            <ReminderForm
              kinds={sec.add}
              noteLabel={sec.note}
              daily={sec.daily}
              titlePlaceholder={sec.key === 'memory' ? 'Passport is in the blue file' : sec.key === 'food' ? 'Milk' : 'What is it?'}
              onSaved={() => setAdding(false)}
            />
            <Button kind="ghost" title="Cancel" onPress={() => setAdding(false)} />
          </Card>
        ) : (
          <Button kind="secondary" icon="add" title={sec.key === 'memory' ? 'Add a note' : sec.scan ? 'Add by hand' : 'Add'} onPress={() => setAdding(true)} />
        )}

        {sec.key === 'food' ? <SectionTitle count={open.length || undefined}>Expiry dates</SectionTitle> : open.length ? <SectionTitle count={open.length}>Coming up</SectionTitle> : null}
        {open.length ? (
          <Panel>{open.map((r) => <ReminderCard key={r.id} r={r} onDone={complete} />)}</Panel>
        ) : sec.key !== 'memory' && !(sec.key === 'food' && list.length) ? (
          <Panel><Empty icon={sec.icon} text="Nothing saved here yet." /></Panel>
        ) : null}

        {list.length || sec.key === 'memory' ? (
          <>
            <SectionTitle count={list.length || undefined}>{sec.key === 'memory' ? 'Your notes' : 'Shopping list'}</SectionTitle>
            {list.length ? (
              <Panel>{list.map((r) => <NoteRow key={r.id} r={r} onToggle={r.category === 'grocery' ? toggle : null} onDelete={remove} />)}</Panel>
            ) : (
              <Panel><Empty icon="reader-outline" text="Write down where you kept things, or anything to remember. Ask Remino later: 'Where is my passport?'" /></Panel>
            )}
          </>
        ) : null}

        {done.length ? (
          <>
            <SectionTitle count={done.length}>Done</SectionTitle>
            <Panel>{done.slice(0, 20).map((r) => <ReminderCard key={r.id} r={r} />)}</Panel>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

export function Places({ onBack }) {
  const { reminders, reload } = useApp();
  const [places, setPlaces] = useState([]);
  const [perm, setPerm] = useState(null);
  const [adding, setAdding] = useState(false);
  const refresh = useCallback(() => { loadPlaces().then(setPlaces); hasPermission().then(setPerm); }, []);
  useEffect(() => { refresh(); }, [refresh, adding]);
  const placeRems = reminders.filter((r) => r.place && r.status === 'pending');
  const done = async (r) => { await api.updateReminder(r.id, { status: 'done' }); reload(); };
  return (
    <Screen>
      <TopBar title="Smart Location" onBack={onBack} />
      <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
        <Text style={local.lead}>Get a reminder when you reach a place: buy milk at the shop, take the charger when you leave home.</Text>
        <Banner tone="info" text="Remino checks your location while the app is open or recently used. Reminders when the app is fully closed need the installed version of the app, which is a later step." />
        {perm === false ? <Banner text="Location permission is off. It is asked for when you save your first place." /> : null}

        {adding ? (
          <Card>
            <ReminderForm withPlace titlePlaceholder="Buy milk" saveLabel="Save place reminder" onSaved={() => setAdding(false)} />
            <Button kind="ghost" title="Cancel" onPress={() => setAdding(false)} />
          </Card>
        ) : (
          <Button icon="location-outline" title="New place reminder" onPress={() => setAdding(true)} />
        )}

        <SectionTitle count={placeRems.length || undefined}>Waiting for a place</SectionTitle>
        {placeRems.length ? (
          <Panel>{placeRems.map((r) => <ReminderCard key={r.id} r={r} onDone={done} />)}</Panel>
        ) : (
          <Panel><Empty icon="location-outline" text="No place reminders yet." /></Panel>
        )}

        <SectionTitle count={places.length || undefined}>Saved places</SectionTitle>
        {places.length ? (
          <Panel>
            {places.map((p) => (
              <MenuRow
                key={p.name}
                icon="pin-outline"
                title={p.name}
                hint={`${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`}
                tone={colors.lavenderSoft}
                iconColor={colors.lavender}
                right={<Ionicons name="trash-outline" size={20} color={colors.faint} />}
                onPress={() => Alert.alert(`Remove ${p.name}?`, 'Reminders that already use it keep working.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Remove', style: 'destructive', onPress: async () => setPlaces(await deletePlace(p.name)) },
                ])}
              />
            ))}
          </Panel>
        ) : (
          <Panel><Empty icon="pin-outline" text="Places you save appear here. Stand at the place and tap Save." /></Panel>
        )}
      </ScrollView>
    </Screen>
  );
}

const local = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: BOTTOM_SPACE },
  lead: { fontSize: 15, color: colors.muted, lineHeight: 21, textAlign: 'center', marginBottom: 14 },
  total: { fontFamily: fonts.serif, fontSize: 17, fontWeight: '700', color: colors.ink, textAlign: 'center', marginVertical: 8 },
  hub: { paddingHorizontal: 20 },
  group: { fontSize: 15, fontWeight: '700', color: colors.muted, marginTop: 22, marginBottom: 10, marginLeft: 4 },
  lifeCard: { borderRadius: 26, padding: 16, marginBottom: 12 },
  lifeCardTop: { flexDirection: 'row', alignItems: 'center' },
  lifeCardIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center' },
  lifeCardTitle: { flex: 1, fontSize: 17, fontWeight: '800', color: LIFE_INK, marginLeft: 12 },
  lifeCardGo: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center' },
  lifeCardCount: { fontSize: 30, fontWeight: '800', color: LIFE_INK, marginTop: 12, letterSpacing: -0.6 },
  lifeCardHint: { fontSize: 14.5, color: 'rgba(26,27,33,0.78)', marginTop: 4, lineHeight: 20 },
  lifeGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  lifeTile: { width: '48.5%', minHeight: 136, borderRadius: 30, padding: 14, marginBottom: 10, overflow: 'hidden' },
  lifeTileWide: { width: '100%', minHeight: 0, paddingVertical: 16 },
  lifeTileRow: { flexDirection: 'row', alignItems: 'center' },
  lifeTileIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  lifeTileDeco: { position: 'absolute', right: -30, top: -34, width: 110, height: 110, borderRadius: 55, opacity: 0.07 },
  lifeTileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  lifeTileCount: { fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  lifeTileTitle: { fontSize: 15.5, fontWeight: '800', lineHeight: 20 },
  lifeTileHint: { fontSize: 12.5, marginTop: 3, lineHeight: 17, opacity: 0.8 },
  lifeRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 14 },
  lifeIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  lifeTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  lifeHint: { fontSize: 13.5, color: colors.muted, marginTop: 2 },
  badge: { minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 7, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginLeft: 8, marginRight: 6 },
  badgeText: { fontSize: 13, fontWeight: '800', color: colors.pinkDeep },
  noteRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16 },
  noteIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  noteTitle: { fontSize: 16, fontWeight: '600', color: colors.ink },
  noteText: { fontSize: 14, color: colors.inkSoft, marginTop: 2, lineHeight: 20 },
  scanCard: { backgroundColor: colors.surface, borderRadius: 24, padding: 14, marginBottom: 10 },
  scanIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  scanText: { flex: 1, fontSize: 14.5, color: colors.inkSoft, lineHeight: 20, fontWeight: '600' },
  scanBtn: { width: '48.5%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pinkSoft, borderRadius: 999, paddingVertical: 13 },
  scanBtnText: { fontSize: 15, fontWeight: '800', color: colors.pinkDeep, marginLeft: 8 },
});
