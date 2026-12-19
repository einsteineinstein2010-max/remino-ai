import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { api } from '../api';
import Review, { toRows } from '../Review';
import { BOTTOM_SPACE, Button, Screen, SectionTitle, TopBar } from '../components';
import { colors, fonts } from '../theme';

// [key, title, what it finds, icon]
const KINDS = [
  ['auto', 'Auto-detect', 'Remino decides', 'sparkles-outline'],
  ['timetable', 'Exam timetable', 'A date for each exam', 'school-outline'],
  ['bill', 'Bill', 'Amount and due date', 'receipt-outline'],
  ['invoice', 'Warranty', 'Bill or warranty card: when the warranty ends', 'shield-checkmark-outline'],
  ['notice', 'Notice', 'Events and deadlines', 'document-text-outline'],
];

/** Scan a document (camera) or upload a picture/PDF. Food labels have their own two-step flow. */
export default function ScanScreen({ onBack, upload, warranty, bill, start }) {
  // warranty: opened from Warranty & Returns. Reads a purchase bill, invoice or warranty card.
  // bill: opened from Bills. Reads the amount and the due date.
  // start: 'camera' | 'photo' | 'pdf' opens that picker straight away (the scan buttons in My Life).
  const [kind, setKind] = useState(warranty ? 'invoice' : bill ? 'bill' : 'auto');
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(null);

  const run = async (uri, mime, name) => {
    setBusy(true);
    try {
      const res = await api.extract(uri, mime, name, kind);
      setReview({ rows: toRows(res.candidates), warnings: res.warnings, mock: res.mock });
    } catch (e) {
      Alert.alert('Scan failed', e.message);
    } finally {
      setBusy(false);
    }
  };

  const camera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Camera permission is needed to scan documents.');
    const r = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (!r.canceled) run(r.assets[0].uri, r.assets[0].mimeType, 'scan.jpg');
  };
  const gallery = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ quality: 0.7 });
    if (!r.canceled) run(r.assets[0].uri, r.assets[0].mimeType, 'upload.jpg');
  };
  const pdf = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (!r.canceled) run(r.assets[0].uri, 'application/pdf', r.assets[0].name || 'upload.pdf');
  };

  useEffect(() => {
    if (!start) return undefined;
    const t = setTimeout(() => { if (start === 'camera') camera(); else if (start === 'pdf') pdf(); else gallery(); }, 250);
    return () => clearTimeout(t);
  }, [start]); // eslint-disable-line react-hooks/exhaustive-deps

  if (review) {
    return (
      <Review
        initial={review.rows}
        warnings={review.warnings}
        mock={review.mock}
        source="scan"
        onCancel={() => setReview(null)}
        onSaved={onBack}
      />
    );
  }

  return (
    <Screen>
      <TopBar title={warranty ? 'Scan for warranty' : bill ? 'Scan a bill' : upload ? 'Upload' : 'Scan a document'} onBack={onBack} />
      <ScrollView contentContainerStyle={local.content}>
        <Text style={local.lead}>
          {warranty
            ? 'Photograph the purchase bill, invoice or warranty card. Remino finds the purchase date and warranty period and works out when the cover ends. You check it before saving.'
            : bill
              ? 'Photograph an electricity, water, phone or any other bill. Remino reads how much you need to pay and the due date, and shows the amount on the reminder. You check them before saving.'
              : `${upload ? 'Pick a photo or PDF from your phone.' : 'Photograph a document.'} Remino finds the dates and you approve them.`}
        </Text>

        <SectionTitle>What is it?</SectionTitle>
        <View style={local.grid}>
          {KINDS.map(([key, label, hint, icon]) => {
            const on = kind === key;
            return (
              <TouchableOpacity
                key={key}
                activeOpacity={0.85}
                onPress={() => setKind(key)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[local.tile, on && local.tileOn]}
              >
                <View style={[local.tileIcon, on && { backgroundColor: colors.pink }]}>
                  <Ionicons name={icon} size={20} color={on ? '#FFFFFF' : colors.pinkDeep} />
                </View>
                <Text style={local.tileTitle}>{label}</Text>
                <Text style={local.tileHint}>{hint}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={{ marginTop: 12 }}>
          {upload ? (
            <>
              <Button icon="image-outline" title="Choose a photo" onPress={gallery} disabled={busy} />
              <Button kind="secondary" icon="document-outline" title="Choose a PDF" onPress={pdf} disabled={busy} />
            </>
          ) : (
            <>
              <Button icon="camera-outline" title="Take a photo" onPress={camera} disabled={busy} />
              <Button kind="secondary" icon="image-outline" title="Use a photo from the gallery" onPress={gallery} disabled={busy} />
              {bill || warranty ? <Button kind="ghost" icon="document-outline" title="Choose a PDF" onPress={pdf} disabled={busy} /> : null}
            </>
          )}
        </View>

        {busy ? (
          <View style={local.busy}>
            <ActivityIndicator color={colors.pink} />
            <Text style={local.busyText}>Reading your document. This can take up to a minute.</Text>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const local = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: BOTTOM_SPACE },
  lead: { fontSize: 15, color: colors.muted, lineHeight: 21, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  tile: { width: '48.5%', backgroundColor: colors.surface, borderRadius: 22, borderWidth: 2, borderColor: colors.surface, padding: 14, marginBottom: 12 },
  tileOn: { borderColor: colors.pink },
  tileIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  tileTitle: { fontFamily: fonts.serif, fontSize: 15, fontWeight: '700', color: colors.ink },
  tileHint: { fontSize: 13, color: colors.muted, marginTop: 2, lineHeight: 18 },
  busy: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 20, padding: 14, marginTop: 16 },
  busyText: { flex: 1, marginLeft: 12, color: colors.inkSoft, fontSize: 14, lineHeight: 20 },
});
