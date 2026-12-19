import React, { useState } from 'react';
import { Alert, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { api } from './api';
import { useApp } from './AppContext';
import { AlarmToggle, Button, DateField, Field, Pill, parseDateInput, s } from './components';
import PlacePicker from './PlacePicker';
import { colors } from './theme';

const DEFAULT_KINDS = [
  ['task', 'Task', true], ['bill', 'Bill', true], ['event', 'Event', true],
  ['appointment', 'Appointment', true], ['exam', 'Exam', true],
];

const todayAt = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(h)}:${pad(m)}:00`;
};

/**
 * Add one reminder by hand. Used by Create and by each My Life section.
 * kinds: [[category, label, needsDate]]. daily: habits (time only, repeats every day).
 * withPlace: start with the place section open (Smart Location).
 */
export default function ReminderForm({ kinds = DEFAULT_KINDS, noteLabel, daily, withPlace, onSaved, saveLabel = 'Save', titlePlaceholder = 'Pay college fees' }) {
  const { reload, restartPlaces } = useApp();
  const [category, setCategory] = useState(kinds[0][0]);
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState('');
  const [time, setTime] = useState('07:00');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [usePlace, setUsePlace] = useState(!!withPlace);
  const [alarm, setAlarm] = useState(false);
  const [place, setPlace] = useState(null);
  const [busy, setBusy] = useState(false);

  const kind = kinds.find((k) => k[0] === category) || kinds[0];
  const needsDate = kind[2] && !(usePlace && place);

  const save = async () => {
    if (!title.trim()) return Alert.alert('Add a title');
    let due = null;
    if (daily) {
      if (!/^\d{1,2}:\d{2}$/.test(time.trim())) return Alert.alert('Check the time', 'Use 24-hour time like 07:00 or 21:30.');
      due = todayAt(time.trim());
    } else if (when.trim()) {
      due = parseDateInput(when);
      if (!due) return Alert.alert('Pick a date', 'Tap the date box to choose a day, or tap a quick choice.');
    }
    if (needsDate && !due) return Alert.alert('Pick a date', 'Tap Today, Tomorrow or another choice, or type a date.');
    if (usePlace && !place) return Alert.alert('Pick a place', 'Choose one of your places or save where you are now.');

    const extra = {};
    if (note.trim()) extra.note = note.trim();
    if (amount.trim() && !isNaN(Number(amount))) extra.amount = Number(amount);
    if (alarm && due) extra.alarm = true;

    setBusy(true);
    try {
      const created = await api.createReminder({
        title: title.trim(), category, due_at: due, source: 'manual', extra,
        place: usePlace ? place : null,
        recurrence: daily ? 'FREQ=DAILY' : null,
      });
      setTitle(''); setWhen(''); setNote(''); setAmount(''); setAlarm(false);
      await reload(); // also sets the phone alerts for it
      if (usePlace) restartPlaces();
      onSaved && onSaved(created);
    } catch (e) {
      Alert.alert('Could not save', e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      {kinds.length > 1 ? (
        <View style={[s.quickRow, { marginBottom: 8 }]}>
          {kinds.map(([key, label]) => <Pill key={key} small label={label} active={category === key} onPress={() => setCategory(key)} />)}
        </View>
      ) : null}

      <Field label="What is it?" value={title} onChangeText={setTitle} placeholder={titlePlaceholder} />

      {daily ? (
        <Field label="Every day at (24-hour)" value={time} onChangeText={setTime} placeholder="07:00" keyboardType="numbers-and-punctuation" />
      ) : kind[2] ? (
        <DateField label={usePlace && place ? 'When (optional with a place)' : 'When'} value={when} onChange={setWhen} />
      ) : null}

      {daily || kind[2] || when.trim() ? <AlarmToggle value={alarm} onChange={setAlarm} /> : null}

      {category === 'bill' || category === 'subscription' ? (
        <Field label="Amount in rupees (optional)" value={amount} onChangeText={setAmount} placeholder="850" keyboardType="numeric" />
      ) : null}

      {noteLabel ? <Field label={noteLabel} value={note} onChangeText={setNote} placeholder="Blue file, top shelf of the cupboard" multiline /> : null}

      {!daily ? (
        <TouchableOpacity activeOpacity={0.8} onPress={() => setUsePlace(!usePlace)} style={local.placeToggle}>
          <Switch value={usePlace} onValueChange={setUsePlace} trackColor={{ false: colors.lineStrong, true: colors.lavender }} thumbColor="#FFFFFF" />
          <Text style={local.placeText}>Remind me at a place</Text>
        </TouchableOpacity>
      ) : null}
      {usePlace && !daily ? <PlacePicker value={place} onChange={setPlace} /> : null}

      <Button title={busy ? 'Saving...' : saveLabel} onPress={save} disabled={busy} style={{ marginTop: 8 }} />
    </View>
  );
}

const local = StyleSheet.create({
  placeToggle: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.lavenderSoft, borderRadius: 16, paddingVertical: 6, paddingHorizontal: 8, marginBottom: 12 },
  placeText: { marginLeft: 8, color: colors.ink, fontSize: 15, fontWeight: '600' },
});
