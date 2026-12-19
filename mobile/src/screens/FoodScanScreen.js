import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../api';
import Review, { toRows } from '../Review';
import { BOTTOM_SPACE, Banner, Button, Field, ProductCard, Screen, TopBar } from '../components';
import { colors, fonts } from '../theme';

const SAVED_KEY = 'remino.myProducts';
const loadSaved = async () => { try { return JSON.parse((await AsyncStorage.getItem(SAVED_KEY)) || '{}'); } catch { return {}; } };
const saveName = async (code, name) => { try { const m = await loadSaved(); m[code] = name; await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(m)); } catch {} };

const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e'];

function Steps({ step }) {
  const items = [['barcode', '1', 'Barcode'], ['date', '2', 'Date']];
  return (
    <View style={local.steps}>
      {items.map(([key, n, label], i) => {
        const on = key === step;
        const done = step === 'date' && key === 'barcode';
        return (
          <View key={key} style={local.stepItem}>
            {i > 0 ? <View style={[local.stepLine, (on || done) && { backgroundColor: colors.pink }]} /> : null}
            <View style={[local.stepDot, (on || done) && { backgroundColor: colors.pink }]}>
              {done ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : <Text style={[local.stepNum, on && { color: '#FFFFFF' }]}>{n}</Text>}
            </View>
            <Text style={[local.stepLabel, on && { color: colors.ink }]}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Food label in two photos:
 *   1. the BARCODE, to find which product it is (Open Food Facts, free)
 *   2. the USE-BY / BEST-BEFORE date, read by the AI
 * The two are joined into one reminder that the person checks before saving.
 */
export default function FoodScanScreen({ onBack }) {
  const [perm, requestPerm] = useCameraPermissions();
  const [step, setStep] = useState('barcode'); // barcode | date
  const [typing, setTyping] = useState(false);
  const [code, setCode] = useState('');
  const [looking, setLooking] = useState(false);
  const [product, setProduct] = useState(null); // response from /products
  const [name, setName] = useState('');
  const [reading, setReading] = useState(false);
  const [review, setReview] = useState(null);
  const locked = useRef(false); // the camera reports the same barcode many times a second

  const lookup = async (raw) => {
    setLooking(true);
    try {
      const mine = (await loadSaved())[String(raw).replace(/\D/g, '')];
      const p = mine
        ? { barcode: String(raw).replace(/\D/g, ''), found: true, name: mine, message: 'You named this product before.' }
        : await api.product(raw);
      setProduct(p);
      setName(p.found ? [p.brand && p.name && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? p.brand : null, p.name].filter(Boolean).join(' ') : '');
      setStep('date');
    } catch (e) {
      Alert.alert('Could not look up the barcode', e.message);
      locked.current = false;
    } finally {
      setLooking(false);
    }
  };

  const onScanned = ({ data }) => {
    if (locked.current || !data) return;
    locked.current = true;
    lookup(data);
  };

  const skipBarcode = () => { setProduct(null); setName(''); setStep('date'); };

  const readName = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Camera permission is needed.');
    const r = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    if (r.canceled) return;
    setReading(true);
    try {
      const res = await api.extract(r.assets[0].uri, r.assets[0].mimeType, 'front.jpg', 'dairy');
      const t = (res.candidates || []).map((c) => c.extra && c.extra.product).find(Boolean) || (res.candidates[0] && res.candidates[0].title);
      if (t) setName(String(t).slice(0, 80)); else Alert.alert('Could not read a name', 'Type the name instead.');
    } catch (e) {
      Alert.alert('Could not read the name', e.message);
    } finally {
      setReading(false);
    }
  };

  const readDate = async (fromCamera) => {
    let r;
    if (fromCamera) {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) return Alert.alert('Camera permission is needed.');
      r = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    } else {
      r = await ImagePicker.launchImageLibraryAsync({ quality: 0.8 });
    }
    if (r.canceled) return;
    setReading(true);
    try {
      if (product && !product.found && name.trim()) saveName(product.barcode, name.trim()); // next scan finds it
      const res = await api.extract(r.assets[0].uri, r.assets[0].mimeType, 'label.jpg', 'dairy');
      const extra = product && product.found
        ? { barcode: product.barcode, brand: product.brand, quantity: product.quantity, product: name || product.name, image_url: product.image_url }
        : product ? { barcode: product.barcode, product: name } : { product: name };
      // Keep only the expiry-type dates; the product name from the barcode wins over the AI's guess.
      const cands = res.candidates.filter((c) => c.category === 'food_expiry' || res.candidates.length === 1);
      const rows = toRows(cands, (c) => ({
        title: name.trim() || c.title || (product ? `Food item ${String(product.barcode).slice(-4)}` : 'Food item'),
        category: 'food_expiry',
        extra: { ...(c.extra || {}), ...extra },
      }));
      setReview({ rows, warnings: res.warnings, mock: res.mock, extra });
    } catch (e) {
      Alert.alert('Could not read the date', e.message);
    } finally {
      setReading(false);
    }
  };

  if (review) {
    return (
      <Review
        title="Check the food label"
        subtitle="Remino copies what the label says. It never decides whether food is safe to eat."
        header={<ProductCard product={product} name={name} />}
        initial={review.rows}
        warnings={review.warnings}
        mock={review.mock}
        source="scan"
        blank={{ title: name.trim() || 'Food item', category: 'food_expiry', extra: review.extra }}
        onCancel={() => setReview(null)}
        onSaved={onBack}
      />
    );
  }

  // ------------------------------------------------------------ step 2: date
  if (step === 'date') {
    return (
      <Screen>
        <TopBar title="Food label" onBack={() => { locked.current = false; setStep('barcode'); }} />
        <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
          <Steps step="date" />
          {product ? <ProductCard product={product} name={name} /> : null}
          {product && !product.found ? <Banner text={product.message || 'Product not found. Type its name once and Remino remembers it on this phone.'} /> : null}
          <View style={local.card}>
            <Field label="Product name" value={name} onChangeText={setName} placeholder="Aavin toned milk 500 ml" />
            {product && !product.found ? <Button kind="secondary" icon="text-outline" title="Read the name from the front of the pack" onPress={readName} disabled={reading} /> : null}
            <Text style={local.h2}>Now photograph the date</Text>
            <Text style={local.lead}>Get close to the words "Use by", "Best before" or "Exp" so they are sharp. If the pack only shows a packed date and "best before 6 months", photograph both.</Text>
            <Button icon="camera-outline" title="Take a photo of the date" onPress={() => readDate(true)} disabled={reading} />
            <Button kind="secondary" icon="image-outline" title="Choose from gallery" onPress={() => readDate(false)} disabled={reading} />
          </View>
          {reading ? (
            <View style={local.busy}>
              <ActivityIndicator color={colors.pink} />
              <Text style={local.busyText}>Reading the date...</Text>
            </View>
          ) : null}
        </ScrollView>
      </Screen>
    );
  }

  // --------------------------------------------------------- step 1: barcode
  const camOk = perm && perm.granted;
  return (
    <Screen>
      <TopBar title="Food label" onBack={onBack} />
      <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
        <Steps step="barcode" />
        <Text style={local.lead}>Point the camera at the barcode. Remino looks up the product for you.</Text>

        {!typing ? (
          camOk ? (
            <View style={local.camBox}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
                onBarcodeScanned={looking ? undefined : onScanned}
              />
              <View pointerEvents="none" style={local.frame} />
              {looking ? (
                <View style={local.camOverlay}>
                  <ActivityIndicator color="#FFFFFF" />
                  <Text style={local.camOverlayText}>Looking up the product...</Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={[local.camBox, local.camAsk]}>
              <Ionicons name="barcode-outline" size={40} color={colors.pinkDeep} />
              <Text style={[local.lead, { marginVertical: 12 }]}>Remino needs the camera to read the barcode.</Text>
              <Button small title="Allow camera" onPress={requestPerm} />
            </View>
          )
        ) : (
          <View style={local.card}>
            <Field label="Numbers under the barcode" value={code} onChangeText={setCode} placeholder="8901234567890" keyboardType="number-pad" />
            <Button title={looking ? 'Looking up...' : 'Find product'} onPress={() => lookup(code)} disabled={looking || code.trim().length < 8} />
          </View>
        )}

        <Button kind="secondary" icon={typing ? 'scan-outline' : 'keypad-outline'} title={typing ? 'Use the camera instead' : 'Type the barcode number'} onPress={() => setTyping(!typing)} />
        <Button kind="ghost" title="No barcode? Skip to the date" onPress={skipBarcode} />
      </ScrollView>
    </Screen>
  );
}

const local = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: BOTTOM_SPACE },
  lead: { fontSize: 15, color: colors.muted, lineHeight: 21, textAlign: 'center', marginBottom: 14 },
  h2: { fontFamily: fonts.serif, fontSize: 20, fontWeight: '700', color: colors.ink, textAlign: 'center', marginTop: 8, marginBottom: 6 },
  card: { backgroundColor: colors.surface, borderRadius: 24, padding: 16, marginBottom: 12 },
  camBox: { height: 300, borderRadius: 28, overflow: 'hidden', backgroundColor: colors.ink, marginBottom: 14 },
  camAsk: { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', padding: 20 },
  frame: { position: 'absolute', left: '12%', right: '12%', top: '30%', bottom: '30%', borderWidth: 3, borderColor: '#FFFFFF', borderRadius: 18 },
  camOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(28,20,33,0.6)', alignItems: 'center', justifyContent: 'center' },
  camOverlayText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600', marginTop: 10 },
  busy: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 20, padding: 14 },
  busyText: { flex: 1, marginLeft: 12, color: colors.inkSoft, fontSize: 14 },

  steps: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', marginBottom: 14 },
  stepItem: { flexDirection: 'row', alignItems: 'center' },
  stepLine: { width: 40, height: 3, borderRadius: 2, backgroundColor: colors.lineStrong, marginHorizontal: 8 },
  stepDot: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center' },
  stepNum: { fontSize: 14, fontWeight: '700', color: colors.pinkDeep },
  stepLabel: { fontSize: 14, fontWeight: '700', color: colors.muted, marginLeft: 8 },
});
