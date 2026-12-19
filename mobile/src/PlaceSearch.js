import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { api } from './api';
import { addRecent, deletePlace, distanceM, fmtDistance, loadPlaces, loadRecent, roughPosition, savePlace } from './places';
import { colors } from './theme';
import MapPicker from './MapPicker';

const near = (a, b) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

/**
 * Full-screen place search (like a maps app): type a shop or area, pick a result.
 * Hearts save a place to "Your places". Recent picks show when the box is empty.
 * onPick({ name, address, lat, lng }).
 */
export default function PlaceSearch({ visible, onClose, onPick }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [recent, setRecent] = useState([]);
  const [saved, setSaved] = useState([]);
  const [pos, setPos] = useState(null);
  const seq = useRef(0);
  const [mapFor, setMapFor] = useState(undefined); // undefined = closed, null = my position, or a place

  useEffect(() => {
    if (!visible) return;
    setQ(''); setHits([]); setError(null);
    loadRecent().then(setRecent);
    loadPlaces().then(setSaved);
    roughPosition().then(setPos);
  }, [visible]);

  // Search as you type, waiting for a short pause so we do not send every letter.
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) { setHits([]); setBusy(false); setError(null); return undefined; }
    const my = ++seq.current;
    setBusy(true);
    const t = setTimeout(async () => {
      try {
        const res = await api.placeSearch(text, pos);
        if (my === seq.current) { setHits(res); setError(null); }
      } catch (e) {
        if (my === seq.current) { setHits([]); setError(e.message); }
      } finally {
        if (my === seq.current) setBusy(false);
      }
    }, 450);
    return () => clearTimeout(t);
  }, [q, pos]);

  const isSaved = (p) => saved.some((x) => near(x, p) || x.name === p.name);
  const heart = async (p) => {
    if (isSaved(p)) {
      const match = saved.find((x) => near(x, p) || x.name === p.name);
      setSaved(await deletePlace(match.name));
    } else {
      setSaved(await savePlace({ name: p.name, lat: p.lat, lng: p.lng, address: p.address || '' }));
    }
  };
  // Results open on the map first, so you can see where it is before choosing.
  const preview = (p) => setMapFor({ name: p.name, address: p.address || '', lat: p.lat, lng: p.lng });
  const choose = async (p) => {
    const place = { name: p.name, address: p.address || '', lat: p.lat, lng: p.lng };
    addRecent(place);
    onPick(place);
  };
  const useHere = () => setMapFor(null);

  const dist = (p) => (p.distance_m !== null && p.distance_m !== undefined ? p.distance_m : pos ? distanceM(pos, p) : null);
  const typing = q.trim().length >= 2;
  const list = typing
    ? hits.map((h) => ({ ...h, icon: 'location' }))
    : [...saved.map((p) => ({ ...p, icon: 'heart' })), ...recent.filter((r) => !saved.some((x) => near(x, r))).map((p) => ({ ...p, icon: 'time-outline' }))];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: colors.surface }}>
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1 }}>
          <View style={st.top}>
            <TouchableOpacity onPress={onClose} style={st.back} accessibilityRole="button" accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={24} color={colors.ink} />
            </TouchableOpacity>
            <View style={st.box}>
              <Ionicons name="search" size={18} color={colors.muted} />
              <TextInput
                style={st.input} value={q} onChangeText={setQ} placeholder="Search a shop or place" placeholderTextColor={colors.faint}
                autoFocus returnKeyType="search" autoCorrect={false} accessibilityLabel="Search a shop or place"
              />
              {q ? (
                <TouchableOpacity onPress={() => setQ('')} accessibilityLabel="Clear search" hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name="close-circle" size={22} color={colors.faint} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
          <View style={st.chips}>
            <TouchableOpacity style={st.chip} onPress={useHere} accessibilityRole="button">
              <Ionicons name="navigate" size={16} color={colors.pink} />
              <Text style={st.chipText}>Use my current location</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[st.chip, { marginLeft: 8 }]} onPress={() => setMapFor(null)} accessibilityRole="button" accessibilityLabel="Pick on the map">
              <Ionicons name="map" size={16} color={colors.pink} />
              <Text style={st.chipText}>Map</Text>
            </TouchableOpacity>
          </View>
          <View style={st.rule} />

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 30 }}>
            {error ? <Text style={st.error}>{error}</Text> : null}
            {!typing && list.length === 0 ? (
              <Text style={st.hint}>Type the name of a shop, college or area, for example "Reliance" or "Gandhipuram".</Text>
            ) : null}
            {!typing && list.length ? <Text style={st.section}>{saved.length ? 'Your places and recent' : 'Recent'}</Text> : null}
            {typing && busy && hits.length === 0 ? <ActivityIndicator color={colors.pink} style={{ marginTop: 24 }} /> : null}
            {typing && !busy && !error && hits.length === 0 ? (
              <Text style={st.hint}>No places found for "{q.trim()}". Try a shorter name or the area, or use your current location when you are there.</Text>
            ) : null}
            {list.map((p, i) => {
              const d = dist(p);
              const fav = isSaved(p);
              return (
                <React.Fragment key={`${p.name}${p.lat}${p.lng}${i}`}>
                {i > 0 ? <View style={st.dash} /> : null}
                <View style={st.row}>
                  <TouchableOpacity style={st.rowMain} onPress={() => preview(p)} accessibilityRole="button" accessibilityLabel={`${p.name}${d !== null ? `, ${fmtDistance(d)} away` : ''}${p.address ? `, ${p.address}` : ''}`}>
                    <View style={st.left}>
                      <Ionicons name={p.icon === 'location' ? 'location' : p.icon} size={22} color={p.icon === 'heart' ? colors.pink : colors.inkSoft} />
                      {d !== null ? <Text style={st.dist}>{fmtDistance(d)}</Text> : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={st.name} numberOfLines={1}>{p.name}</Text>
                      {p.address ? <Text style={st.addr} numberOfLines={1}>{p.address}</Text> : null}
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => heart(p)} style={st.heart} accessibilityRole="button" accessibilityLabel={fav ? `Remove ${p.name} from your places` : `Save ${p.name} to your places`}>
                    <Ionicons name={fav ? 'heart' : 'heart-outline'} size={24} color={fav ? colors.pink : colors.muted} />
                  </TouchableOpacity>
                </View>
                </React.Fragment>
              );
            })}
            {typing && hits.length ? <Text style={st.credit}>Search by OpenStreetMap. Small local shops may be missing.</Text> : null}
          </ScrollView>
        </SafeAreaView>
        <MapPicker
          visible={mapFor !== undefined}
          place={mapFor || null}
          onClose={() => setMapFor(undefined)}
          onSearch={() => setMapFor(undefined)}
          onConfirm={(p) => { setMapFor(undefined); loadPlaces().then(setSaved); choose(p); }}
        />
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingTop: 10 },
  back: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  box: { flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderColor: colors.pink, borderRadius: 16, paddingHorizontal: 12, marginRight: 6 },
  input: { flex: 1, fontSize: 17, color: colors.ink, paddingVertical: 12, marginLeft: 8 },
  chips: { flexDirection: 'row', paddingHorizontal: 18, paddingVertical: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: colors.lineStrong, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  chipText: { marginLeft: 8, fontSize: 15, fontWeight: '700', color: colors.ink },
  rule: { height: 1, backgroundColor: colors.line },
  section: { fontSize: 13, fontWeight: '700', color: colors.muted, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 10 },
  dash: { borderTopWidth: 1, borderStyle: 'dashed', borderTopColor: colors.lineStrong, marginLeft: 82, marginRight: 16 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  left: { width: 58, alignItems: 'center', marginRight: 6 },
  dist: { fontSize: 12, color: colors.muted, marginTop: 3 },
  name: { fontSize: 17, fontWeight: '800', color: colors.ink },
  addr: { fontSize: 14, color: colors.inkSoft, marginTop: 3 },
  heart: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 15, lineHeight: 21, color: colors.muted, paddingHorizontal: 20, paddingTop: 18 },
  error: { fontSize: 14, color: colors.red, paddingHorizontal: 20, paddingTop: 14 },
  credit: { fontSize: 12, color: colors.faint, textAlign: 'center', marginTop: 16 },
});
