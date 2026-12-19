import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { api } from './api';
import { Banner, Button, Sheet } from './components';
import { colors } from './theme';

/**
 * Scan a shopping list or a shop bill into Groceries or In stock.
 * Shows the items found; the user unticks or fixes any before adding. Nothing is saved until then.
 * onAdd(items: [{ name, quantity }]) returns a promise.
 * start="camera" opens the camera straight away (the camera buttons on the Family lists).
 */
export default function ListScanner({ visible, target = 'grocery', start = null, onClose, onAdd }) {
  const [phase, setPhase] = useState('pick'); // pick | reading | review
  const [items, setItems] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [adding, setAdding] = useState(false);
  const where = target === 'grocery' ? 'Groceries' : 'In stock';

  useEffect(() => { if (visible) { setPhase('pick'); setItems([]); setWarnings([]); setAdding(false); } }, [visible]);

  const read = async (camera) => {
    let r;
    if (camera) {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) return Alert.alert('Camera permission is needed to scan.');
      r = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    } else {
      r = await ImagePicker.launchImageLibraryAsync({ quality: 0.8 });
    }
    if (r.canceled) return;
    setPhase('reading');
    try {
      const a = r.assets[0];
      const res = await api.scanItems(a.uri, a.mimeType, a.fileName);
      setItems(res.items.map((it, i) => ({ key: String(i), name: it.name, quantity: it.quantity || '', on: true })));
      setWarnings(res.warnings || []);
      setPhase('review');
    } catch (e) {
      setPhase('pick');
      Alert.alert('Could not read the photo', e.message);
    }
  };

  // Opened from a camera button: go straight to the camera once the sheet has slid in.
  useEffect(() => {
    if (!visible || !start) return undefined;
    const t = setTimeout(() => read(start === 'camera'), 350);
    return () => clearTimeout(t);
  }, [visible, start]); // eslint-disable-line react-hooks/exhaustive-deps

  const chosen = items.filter((i) => i.on && i.name.trim());
  const set = (key, patch) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  const add = async () => {
    setAdding(true);
    try {
      await onAdd(chosen.map((i) => ({ name: i.name.trim(), quantity: i.quantity.trim() || null })));
      onClose();
    } finally {
      setAdding(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={phase === 'review' ? `Found ${items.length} ${items.length === 1 ? 'item' : 'items'}` : `Scan into ${where}`}>
      {phase === 'pick' ? (
        <>
          <Text style={st.lead}>Photograph a shopping list (written or printed) or a shop bill. Remino reads the item names and you choose which to add.</Text>
          <View style={st.choices}>
            <TouchableOpacity style={st.choice} onPress={() => read(true)} accessibilityRole="button">
              <View style={st.choiceIcon}><Ionicons name="camera" size={26} color="#FFFFFF" /></View>
              <Text style={st.choiceText}>Take a photo</Text>
            </TouchableOpacity>
            <TouchableOpacity style={st.choice} onPress={() => read(false)} accessibilityRole="button">
              <View style={[st.choiceIcon, { backgroundColor: colors.lavender }]}><Ionicons name="images" size={24} color="#FFFFFF" /></View>
              <Text style={st.choiceText}>From gallery</Text>
            </TouchableOpacity>
          </View>
        </>
      ) : null}

      {phase === 'reading' ? (
        <View style={st.busy}>
          <ActivityIndicator color={colors.pink} size="large" />
          <Text style={st.busyText}>Reading the items...</Text>
        </View>
      ) : null}

      {phase === 'review' ? (
        <>
          {warnings.map((w) => <Banner key={w} text={w} />)}
          {items.length === 0 ? (
            <Text style={st.lead}>No items could be read. Try a closer photo in good light.</Text>
          ) : (
            <View style={st.list}>
              {items.map((it) => (
                <View key={it.key} style={st.row}>
                  <TouchableOpacity onPress={() => set(it.key, { on: !it.on })} style={[st.box, it.on && st.boxOn]} accessibilityRole="checkbox" accessibilityState={{ checked: it.on }} accessibilityLabel={it.name}>
                    {it.on ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
                  </TouchableOpacity>
                  <TextInput style={[st.name, !it.on && st.off]} value={it.name} onChangeText={(v) => set(it.key, { name: v })} />
                  <TextInput style={[st.qty, !it.on && st.off]} value={it.quantity} onChangeText={(v) => set(it.key, { quantity: v })} placeholder="qty" placeholderTextColor={colors.faint} />
                </View>
              ))}
            </View>
          )}
          <Button
            icon="add-circle-outline"
            title={adding ? 'Adding...' : chosen.length ? `Add ${chosen.length} to ${where}` : 'Nothing ticked'}
            onPress={add}
            disabled={adding || !chosen.length}
          />
          <Button kind="ghost" small title="Scan another photo" onPress={() => setPhase('pick')} style={{ alignSelf: 'center' }} />
        </>
      ) : null}
    </Sheet>
  );
}

const st = StyleSheet.create({
  lead: { fontSize: 15, lineHeight: 21, color: colors.inkSoft, marginBottom: 16 },
  choices: { flexDirection: 'row', marginHorizontal: -6 },
  choice: { flex: 1, backgroundColor: colors.surface, borderRadius: 22, paddingVertical: 20, alignItems: 'center', marginHorizontal: 6 },
  choiceIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  choiceText: { fontSize: 15, fontWeight: '700', color: colors.ink },
  busy: { alignItems: 'center', paddingVertical: 40 },
  busyText: { marginTop: 12, fontSize: 15, color: colors.inkSoft },
  list: { backgroundColor: colors.surface, borderRadius: 22, paddingVertical: 4, marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 4 },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  boxOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  name: { flex: 1, fontSize: 16, color: colors.ink, paddingVertical: 10 },
  qty: { width: 72, fontSize: 14, color: colors.inkSoft, textAlign: 'right', paddingVertical: 10 },
  off: { color: colors.faint, textDecorationLine: 'line-through' },
});
