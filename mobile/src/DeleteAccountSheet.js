import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';
import { clearVault } from './vault';
import { Button, Sheet } from './components';
import { colors } from './theme';

const WORD = 'DELETE';
const KEEP = ['remino.prefs.v1']; // theme and dark mode belong to the phone, not the account

const GONE = [
  'All your reminders, bills, subscriptions and notes',
  'Your monthly budget and all spending',
  'Your name, photo and WhatsApp number',
  'Your place in family circles. Your circle passes to the next member.',
  'Document Vault photos, saved places and scanned product names on this phone',
];

/** Clears what Remino saved on this phone for the account (not theme settings). */
async function clearPhone() {
  try { await Notifications.cancelAllScheduledNotificationsAsync(); } catch {}
  try { await clearVault(); } catch {} // document photos first: their list is one of the keys below
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('remino.') && !KEEP.includes(k));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {}
}

/**
 * Profile > Delete account. The person types DELETE first, because this cannot be undone.
 * onDeleted runs after the server and the phone are cleared (sign out, or reload in dev mode).
 */
export default function DeleteAccountSheet({ visible, onClose, onDeleted, email }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { if (visible) { setTyped(''); setError(null); } }, [visible]);

  const ready = typed.trim().toUpperCase() === WORD;
  const remove = async () => {
    if (!ready || busy) return;
    setBusy(true); setError(null);
    try {
      await api.deleteAccount();
      await clearPhone();
      onDeleted && onDeleted();
    } catch (e) {
      setError(`Could not delete the account: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={busy ? undefined : onClose} title="Delete account">
      <View style={st.warn}>
        <Ionicons name="warning" size={20} color={colors.red} />
        <Text style={st.warnText}>This cannot be undone.{email ? ` ${email} will be signed out and its login deleted.` : ''}</Text>
      </View>
      <Text style={st.h}>What is deleted</Text>
      {GONE.map((t) => (
        <View key={t} style={st.item}>
          <Ionicons name="close-circle" size={18} color={colors.red} style={{ marginTop: 1 }} />
          <Text style={st.itemText}>{t}</Text>
        </View>
      ))}
      <Text style={st.h}>Type {WORD} to confirm</Text>
      <TextInput
        style={[st.input, ready && { borderColor: colors.red }]} value={typed} onChangeText={setTyped} placeholder={WORD}
        placeholderTextColor={colors.faint} autoCapitalize="characters" autoCorrect={false} accessibilityLabel={`Type ${WORD} to confirm`}
      />
      {error ? <Text style={st.error}>{error}</Text> : null}
      <Button icon="trash-outline" title={busy ? 'Deleting...' : 'Delete my account'} onPress={remove} disabled={!ready || busy} style={{ backgroundColor: colors.red, opacity: ready ? 1 : 0.45 }} />
      <Button kind="ghost" small title="Keep my account" onPress={onClose} disabled={busy} style={{ alignSelf: 'center' }} />
    </Sheet>
  );
}

const st = StyleSheet.create({
  warn: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: colors.redSoft, borderRadius: 16, padding: 12 },
  warnText: { flex: 1, fontSize: 14.5, fontWeight: '700', color: colors.red, marginLeft: 10, lineHeight: 20 },
  h: { fontSize: 15, fontWeight: '800', color: colors.ink, marginTop: 18, marginBottom: 8 },
  item: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  itemText: { flex: 1, fontSize: 14, color: colors.inkSoft, marginLeft: 8, lineHeight: 20 },
  input: { fontSize: 18, fontWeight: '800', letterSpacing: 3, color: colors.ink, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1.5, borderColor: colors.line, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12 },
  error: { color: colors.red, fontSize: 14, marginBottom: 10 },
});
