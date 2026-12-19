import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { API_URL } from './config';
import { serverUrl } from './api';
import { Button, Field, Sheet } from './components';
import { currentPrefs, setPref } from './prefs';
import { colors } from './theme';

const clean = (u) => {
  let v = (u || '').trim().replace(/\/+$/, '');
  if (v && !/^https?:\/\//i.test(v)) v = `${/^[\d.]+(:\d+)?$/.test(v) ? 'http' : 'https'}://${v}`;
  return v;
};

/**
 * Change the server without a new build: a cloud address (https://remino-server.onrender.com)
 * or the laptop's Wi-Fi address (http://192.168.1.5:8000).
 */
export default function ServerSheet({ visible, onClose, onSaved }) {
  const [url, setUrl] = useState('');
  const [test, setTest] = useState(null); // null | 'busy' | { ok, text }

  useEffect(() => { if (visible) { setUrl(serverUrl()); setTest(null); } }, [visible]);

  const check = async (u) => {
    setTest('busy');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 60000); // a free cloud server can take ~50 s to wake up
    try {
      const res = await fetch(`${u}/health`, { signal: ctrl.signal });
      const body = await res.json();
      setTest(body && body.status === 'ok' ? { ok: true, text: `Connected. Database: ${body.store}, reader: ${body.ai}.` } : { ok: false, text: 'It answered, but it is not a Remino server.' });
      return body && body.status === 'ok';
    } catch {
      setTest({ ok: false, text: 'No answer from that address. Check it, and that the server is running.' });
      return false;
    } finally {
      clearTimeout(t);
    }
  };

  const save = async (value) => {
    await setPref({ server: value === API_URL ? '' : value });
    onSaved && onSaved();
    onClose();
  };

  const u = clean(url);
  return (
    <Sheet visible={visible} onClose={onClose} title="Server address">
      <Text style={local.lead}>
        Where Remino keeps your data. Use your cloud server's address so the app works anywhere, or your laptop's Wi-Fi address while testing.
      </Text>
      <Field label="Address" value={url} onChangeText={(v) => { setUrl(v); setTest(null); }} placeholder="https://remino-server.onrender.com" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      {test === 'busy' ? (
        <View style={local.row}><ActivityIndicator color={colors.pink} /><Text style={local.note}>Checking. A sleeping free server can take up to a minute.</Text></View>
      ) : test ? (
        <View style={local.row}>
          <Ionicons name={test.ok ? 'checkmark-circle' : 'alert-circle'} size={20} color={test.ok ? colors.ok : colors.red} />
          <Text style={[local.note, { color: test.ok ? colors.ink : colors.red }]}>{test.text}</Text>
        </View>
      ) : null}
      <Button kind="secondary" icon="pulse-outline" title="Test connection" onPress={() => check(u)} disabled={!u || test === 'busy'} />
      <Button icon="checkmark" title="Save address" onPress={() => save(u)} disabled={!u || test === 'busy'} />
      {currentPrefs().server ? <Button kind="ghost" title={`Use the built-in address (${API_URL})`} onPress={() => save(API_URL)} /> : null}
    </Sheet>
  );
}

const local = StyleSheet.create({
  lead: { fontSize: 14, color: colors.inkSoft, lineHeight: 20, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  note: { flex: 1, marginLeft: 10, fontSize: 14, color: colors.inkSoft, lineHeight: 19 },
});
