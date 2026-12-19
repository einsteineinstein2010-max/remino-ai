import React, { useEffect, useRef, useState } from 'react';
import { Animated, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AlarmToggle, Avatar, Backdrop, DateField, Sheet, TopBar, parseDateInput, toInput, useKeyboardSpace } from './components';
import SwipeButton from './SwipeButton';
import PlacePicker from './PlacePicker';
import { colors } from './theme';

// What each family list asks for.
const KIND = {
  task: { title: 'New task', big: 'What needs doing?', who: 'Give to', verb: 'give', noun: 'task', dated: true, time: [18, 0], done: 'Task given' },
  bill: { title: 'New bill', big: '0', who: 'Who pays', verb: 'give', noun: 'bill', dated: true, time: [10, 0], money: true, done: 'Bill shared' },
  grocery: { title: 'Add to groceries', big: 'What to buy?', who: 'Who buys it', verb: 'add', noun: 'item', dated: false, done: 'Added to groceries' },
  inventory: { title: 'Add to stock', big: 'What do we have?', who: 'Who looks after it', verb: 'add', noun: 'item', dated: false, done: 'Added to stock' },
};
export const ANYONE = '__anyone__';

function firstName(n) {
  return (n || '').replace(/ \(you\)$/, '').split(' ')[0] || n;
}

/**
 * Full-screen "add" for the family circle, modelled on a swipe-to-send payment screen:
 * big entry at the top, pick who it is for (or anyone), then swipe to give it.
 * members: [{ uid, name, photo, color, me }]. onSubmit(fields) returns true when saved.
 */
export default function FamilyComposer({ visible, kind = 'task', members = [], onSubmit, onClose, onScan }) {
  const K = KIND[kind] || KIND.task;
  const keyboard = useKeyboardSpace();
  const [text, setText] = useState('');
  const [amount, setAmount] = useState('');
  const [when, setWhen] = useState('');
  const [place, setPlace] = useState(null);
  const [alarm, setAlarm] = useState(false);
  const [who, setWho] = useState(null); // uid, ANYONE, or null (not picked yet)
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [state, setState] = useState('idle');
  const [toast, setToast] = useState(null);
  const drop = useRef(new Animated.Value(-120)).current;

  useEffect(() => {
    if (visible) {
      setText(''); setAmount(''); setWhen(K.time ? toInput(new Date(new Date().setHours(K.time[0], K.time[1], 0, 0))) : ''); setPlace(null); setAlarm(false); setWho(null); setState('idle'); setToast(null); setSearch('');
      drop.setValue(-120);
    }
  }, [visible, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const person = members.find((m) => m.uid === who);
  const whoName = who === ANYONE ? 'anyone' : person ? (person.me ? 'yourself' : firstName(person.name)) : null;
  const title = text.trim();
  const ready = (K.money ? Number(amount) > 0 && title : title) && who && (!K.dated || parseDateInput(when));

  const swipeLabel = !whoName ? '' : kind === 'task' ? (who === ANYONE ? 'Swipe to share with everyone' : `Swipe to give ${whoName} the task`)
    : kind === 'bill' ? (who === ANYONE ? 'Swipe to share the bill' : `Swipe to give ${whoName} the bill`)
    : `Swipe to add${who === ANYONE ? '' : ` for ${whoName}`}`;
  const disabledLabel = K.money
    ? (!title ? 'Type the bill name first' : !(Number(amount) > 0) ? 'Type the amount first' : 'Pick someone first')
    : (!title ? `Type the ${K.noun} first` : 'Pick someone first');

  const submit = async () => {
    if (!ready || state !== 'idle') return;
    setState('busy');
    const fields = { title: title.slice(0, 120), category: kind, assignee: who === ANYONE ? null : who };
    if (K.dated) {
      fields.due_at = parseDateInput(when);
    }
    if (K.money) fields.extra = { amount: Number(amount) };
    if (K.dated && alarm) fields.extra = { ...(fields.extra || {}), alarm: true };
    if (place) fields.place = place;
    const ok = await onSubmit(fields);
    if (!ok) { setState('idle'); return; }
    setState('done');
    const who2 = who === ANYONE ? 'Everyone in the circle' : person && person.me ? 'You' : firstName(person && person.name);
    setToast({ head: K.done, body: kind === 'task' || kind === 'bill' ? `${who2} will see it on their timeline.` : `${title}${who === ANYONE ? '' : ` · ${who2}`}` });
    Animated.spring(drop, { toValue: 0, useNativeDriver: true, friction: 8 }).start();
    setTimeout(() => {
      Animated.timing(drop, { toValue: -120, duration: 200, useNativeDriver: true }).start();
      onClose && onClose(true);
    }, 1500);
  };

  const shown = members.filter((m) => !search.trim() || m.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => onClose && onClose(false)} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: colors.paper }}>
        <Backdrop />
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1 }}>
          <KeyboardAvoidingView style={{ flex: 1, paddingBottom: keyboard }}>
            <TopBar title={K.title} onBack={() => onClose && onClose(false)} />
            <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
              {/* ---------------------------------------------- big entry */}
              {K.money ? (
                <>
                  {/* Two clear boxes with labels: before, they looked like faint text and people missed them. */}
                  <Text style={st.label}>Bill name</Text>
                  <TextInput
                    style={st.box} value={text} onChangeText={setText} placeholder="Electricity, rent, Wi-Fi..." placeholderTextColor={colors.muted}
                    autoFocus maxLength={60} accessibilityLabel="Bill name" returnKeyType="next"
                  />
                  <Text style={st.label}>Amount</Text>
                  <View style={[st.box, st.moneyBox]}>
                    <Text style={st.currency}>₹</Text>
                    <TextInput
                      style={st.moneyInput} value={amount} onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, '').slice(0, 9))}
                      placeholder="Type the amount" placeholderTextColor={colors.muted} keyboardType="decimal-pad" accessibilityLabel="Amount in rupees"
                    />
                  </View>
                </>
              ) : (
                <TextInput
                  style={st.bigText} value={text} onChangeText={setText} placeholder={K.big} placeholderTextColor={colors.faint}
                  multiline maxLength={120} autoFocus accessibilityLabel={K.big} blurOnSubmit returnKeyType="done"
                />
              )}
              <Text style={st.hint}>{K.dated ? 'Shared with your circle. Everyone gets a reminder.' : 'Shared with your circle.'}</Text>
              {onScan && (kind === 'grocery' || kind === 'inventory') ? (
                <TouchableOpacity onPress={() => onScan(kind)} style={st.scan} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Scan a list or bill with the camera">
                  <Ionicons name="camera" size={20} color={colors.pinkDeep} />
                  <Text style={st.scanText}>Many items? Scan a list or bill instead</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.pinkDeep} />
                </TouchableOpacity>
              ) : null}

              {/* ----------------------------------------------- when */}
              {K.dated ? (
                <View style={st.card}>
                  <DateField label={kind === 'bill' ? 'Due' : 'When'} value={when} onChange={setWhen} time={K.time ? `${K.time[0]}:00` : '09:00'} />
                  <AlarmToggle value={alarm} onChange={setAlarm} style={{ marginBottom: 0, marginTop: 4 }} />
                </View>
              ) : null}

              {/* ---------------------------------------- place (optional) */}
              {kind !== 'inventory' ? (
                <View style={st.card}>
                  <Text style={st.cardLabel}>Place (optional)</Text>
                  <PlacePicker value={place} onChange={setPlace} removable />
                  {place ? <Text style={st.placeNote}>The person it is given to gets a reminder when they reach this place, while Remino is open on their phone.</Text> : null}
                </View>
              ) : null}

              {/* ------------------------------------------------ who */}
              <View style={st.card}>
                <View style={st.whoHead}>
                  <Text style={st.cardLabel}>{K.who}</Text>
                  {whoName ? <Text style={st.whoName} numberOfLines={1}>{who === ANYONE ? 'Anyone' : person.me ? 'You' : person.name}</Text> : null}
                </View>
                <View style={st.whoRow}>
                  <TouchableOpacity style={st.stack} onPress={() => setPicking(true)} activeOpacity={0.8} accessibilityLabel="Choose who">
                    {members.slice(0, 5).map((m, i) => (
                      <Avatar key={m.uid} name={m.name} photo={m.photo} size={42} color={m.color} style={[st.stacked, { marginLeft: i ? -12 : 0, zIndex: 10 - i }]} />
                    ))}
                  </TouchableOpacity>
                  {whoName ? (
                    <TouchableOpacity onPress={() => setPicking(true)} accessibilityLabel={`Chosen: ${whoName}. Change`}>
                      {who === ANYONE ? (
                        <View style={[st.anyone, st.chosenRing]}><Ionicons name="people" size={20} color="#FFFFFF" /></View>
                      ) : (
                        <Avatar name={person.name} photo={person.photo} size={44} color={person.color} style={st.chosenRing} />
                      )}
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity style={st.plus} onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel="Choose who">
                      <Ionicons name="add" size={24} color={colors.onInverse} />
                    </TouchableOpacity>
                  )}
                </View>
                <SwipeButton
                  label={swipeLabel}
                  busyLabel={kind === 'task' || kind === 'bill' ? `Giving to ${whoName === 'anyone' ? 'everyone' : whoName}...` : 'Adding...'}
                  doneLabel={K.done}
                  disabled={!ready}
                  disabledLabel={disabledLabel}
                  state={state}
                  onComplete={submit}
                />
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>

        {/* ------------------------------------------- drop-down notice */}
        {toast ? (
          <Animated.View style={[st.toast, { transform: [{ translateY: drop }] }]} pointerEvents="none" accessibilityLiveRegion="polite">
            <View style={st.toastIcon}><Ionicons name="checkmark" size={20} color="#FFFFFF" /></View>
            <View style={{ flex: 1 }}>
              <Text style={st.toastHead}>{toast.head}</Text>
              <Text style={st.toastBody} numberOfLines={2}>{toast.body}</Text>
            </View>
          </Animated.View>
        ) : null}

        {/* ------------------------------------------- choose who sheet */}
        <Sheet visible={picking} onClose={() => setPicking(false)} title="Choose who">
          <View style={st.search}>
            <Ionicons name="search" size={18} color={colors.muted} />
            <TextInput style={st.searchInput} value={search} onChangeText={setSearch} placeholder="Search your circle" placeholderTextColor={colors.faint} />
          </View>
          <View style={st.grid}>
            <TouchableOpacity style={st.person} onPress={() => { setWho(ANYONE); setPicking(false); }} accessibilityLabel="Anyone">
              <View style={[st.anyone, { width: 56, height: 56, borderRadius: 28 }, who === ANYONE && st.picked]}><Ionicons name="people" size={24} color="#FFFFFF" /></View>
              <Text style={[st.personName, who === ANYONE && st.personOn]}>Anyone</Text>
            </TouchableOpacity>
            {shown.map((m) => (
              <TouchableOpacity key={m.uid} style={st.person} onPress={() => { setWho(m.uid); setPicking(false); }} accessibilityLabel={m.name}>
                <Avatar name={m.name} photo={m.photo} size={56} color={m.color} style={who === m.uid ? st.picked : null} />
                <Text style={[st.personName, who === m.uid && st.personOn]} numberOfLines={1}>{m.me ? 'You' : firstName(m.name)}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {members.length < 2 ? <Text style={st.lonely}>Only you are in this circle so far. Add people from the Members tab.</Text> : null}
        </Sheet>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  scan: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.pinkSoft, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, marginTop: 12 },
  scanText: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.pinkDeep, marginLeft: 10 },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  bigText: { fontSize: 38, lineHeight: 46, fontWeight: '800', color: colors.ink, textAlign: 'center', marginTop: 28, minHeight: 60, letterSpacing: -0.8 },
  moneyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  currency: { fontSize: 24, fontWeight: '800', color: colors.inkSoft, marginRight: 6 },
  bigMoney: { fontSize: 56, fontWeight: '800', color: colors.ink, minWidth: 60, letterSpacing: -1.5, padding: 0 },
  subInput: { fontSize: 17, fontWeight: '600', color: colors.ink, textAlign: 'center', marginTop: 4, paddingVertical: 6 },
  label: { fontSize: 15, fontWeight: '800', color: colors.ink, marginTop: 18, marginBottom: 8 },
  box: { backgroundColor: colors.surface, borderRadius: 18, borderWidth: 2, borderColor: colors.lineStrong, paddingHorizontal: 16, paddingVertical: 14, fontSize: 18, fontWeight: '700', color: colors.ink },
  moneyBox: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  moneyInput: { flex: 1, fontSize: 26, fontWeight: '800', color: colors.ink, paddingVertical: 10 },
  hint: { fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: 8, marginBottom: 22 },
  card: { backgroundColor: colors.surface, borderRadius: 26, padding: 16, marginBottom: 14 },
  cardLabel: { fontSize: 13, fontWeight: '700', color: colors.muted, marginBottom: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  placeNote: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  whoHead: { flexDirection: 'row', justifyContent: 'space-between' },
  whoName: { fontSize: 14, fontWeight: '800', color: colors.ink, maxWidth: '60%' },
  whoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  stack: { flexDirection: 'row' },
  stacked: { borderWidth: 2.5, borderColor: colors.surface },
  plus: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' },
  anyone: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },
  chosenRing: { borderWidth: 2.5, borderColor: colors.pink },
  toast: {
    position: 'absolute', top: 44, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface,
    borderRadius: 22, padding: 14, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 10,
  },
  toastIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.ok, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  toastHead: { fontSize: 15, fontWeight: '800', color: colors.ink },
  toastBody: { fontSize: 13, color: colors.inkSoft, marginTop: 2 },
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 999, paddingHorizontal: 14, marginBottom: 16 },
  searchInput: { flex: 1, fontSize: 15, color: colors.ink, paddingVertical: 11, marginLeft: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  person: { width: '25%', alignItems: 'center', marginBottom: 16 },
  personName: { fontSize: 13, color: colors.inkSoft, marginTop: 6, fontWeight: '600', maxWidth: 76 },
  personOn: { color: colors.ink, fontWeight: '800' },
  picked: { borderWidth: 3, borderColor: colors.pink },
  lonely: { fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: 4 },
});
