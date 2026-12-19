import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import OsmMap from './OsmMap';
import { api } from './api';
import { currentPosition, nameHere, savePlace } from './places';
import { colors } from './theme';

const DELTA = { latitudeDelta: 0.004, longitudeDelta: 0.004 };
const COIMBATORE = { lat: 11.0168, lng: 76.9558 };
const LABELS = [['Home', 'home'], ['Work', 'briefcase'], ['College', 'school']];

/**
 * Full-screen map to see and fine-tune a place: the pin stays in the middle and the map
 * moves under it. Shows the name and address of the spot, lets you save it as Home, Work,
 * College or your own name, then "Use this place".
 * place: { name, address, lat, lng } to start from (or null for your current position).
 * onConfirm({ name, address, lat, lng }), onSearch() for the Change button.
 */
export default function MapPicker({ visible, place, onClose, onConfirm, onSearch }) {
  const map = useRef(null);
  const [center, setCenter] = useState(null);
  const [info, setInfo] = useState({ name: '', address: '' });
  const [looking, setLooking] = useState(false);
  const [saveAs, setSaveAs] = useState(null);
  const [custom, setCustom] = useState('');
  const [addingNew, setAddingNew] = useState(false);
  const [locating, setLocating] = useState(false);
  const [me, setMe] = useState(null); // blue dot: where you are
  const moved = useRef(false);
  const seq = useRef(0);

  useEffect(() => {
    if (!visible) return;
    moved.current = false;
    setSaveAs(null); setCustom(''); setAddingNew(false);
    if (place) {
      setCenter({ lat: place.lat, lng: place.lng });
      setInfo({ name: place.name || '', address: place.address || '' });
    } else {
      setCenter(null);
      setInfo({ name: '', address: '' });
      currentPosition()
        .then((p) => { setCenter(p); setMe(p); lookUp(p); })
        .catch(() => setCenter(COIMBATORE));
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const lookUp = async (p) => {
    const my = ++seq.current;
    setLooking(true);
    const coords = `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
    try {
      const hit = await nameHere(p, api.placeHere);
      if (my === seq.current) setInfo(hit ? { name: hit.name, address: hit.address || coords } : { name: 'Pinned spot', address: coords });
    } finally {
      if (my === seq.current) setLooking(false);
    }
  };

  const onRegion = (r) => {
    const p = { lat: r.latitude, lng: r.longitude };
    if (center && Math.abs(p.lat - center.lat) < 1e-5 && Math.abs(p.lng - center.lng) < 1e-5) return;
    setCenter(p);
    if (moved.current) lookUp(p);
  };

  const locate = async () => {
    setLocating(true);
    try {
      const p = await currentPosition();
      moved.current = true;
      setMe(p);
      if (map.current && map.current.animateToRegion) map.current.animateToRegion({ latitude: p.lat, longitude: p.lng, ...DELTA }, 400);
      setCenter(p);
      lookUp(p);
    } catch {} finally { setLocating(false); }
  };

  const confirm = async () => {
    if (!center) return;
    const label = addingNew ? custom.trim() : saveAs;
    const base = { lat: center.lat, lng: center.lng };
    if (label) {
      const address = [info.name, info.address].filter(Boolean).join(', ');
      await savePlace({ name: label.slice(0, 60), address: address.slice(0, 160), ...base });
      onConfirm({ name: label.slice(0, 60), address: address.slice(0, 160), ...base });
    } else {
      onConfirm({ name: (info.name || 'Pinned spot').slice(0, 60), address: (info.address || '').slice(0, 160), ...base });
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: colors.surface }}>
        <View style={st.mapArea}>
          {center ? (
            <OsmMap
              ref={map}
              style={StyleSheet.absoluteFill}
              center={center}
              me={me}
              onMove={onRegion}
              onUserMove={() => { moved.current = true; }}
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, st.loading]}><ActivityIndicator color={colors.pink} /><Text style={st.loadingText}>Finding you...</Text></View>
          )}
          {/* The pin stays in the middle; move the map to adjust. */}
          <View pointerEvents="none" style={st.pinWrap}>
            <View style={st.pinHead}><View style={st.pinDot} /></View>
            <View style={st.pinStick} />
            <View style={st.pinShadow} />
          </View>
          <SafeAreaView edges={['top']} style={st.topBar} pointerEvents="box-none">
            <TouchableOpacity onPress={onClose} style={st.round} accessibilityRole="button" accessibilityLabel="Back">
              <Ionicons name="arrow-back" size={22} color={colors.ink} />
            </TouchableOpacity>
          </SafeAreaView>
          <TouchableOpacity onPress={locate} style={[st.round, st.locate]} accessibilityRole="button" accessibilityLabel="Go to my location">
            {locating ? <ActivityIndicator color={colors.pink} /> : <Ionicons name="locate" size={22} color={colors.pink} />}
          </TouchableOpacity>
          <Text style={st.hintOnMap}>Move the map to adjust the pin</Text>
        </View>

        <SafeAreaView edges={['bottom']} style={st.sheet}>
          <View style={st.sheetHead}>
            <Text style={st.sheetTitle}>Select the place</Text>
            {onSearch ? (
              <TouchableOpacity onPress={onSearch} style={st.change} accessibilityRole="button"><Text style={st.changeText}>Change</Text></TouchableOpacity>
            ) : null}
          </View>
          <View style={st.addrCard}>
            <View style={st.addrDot}><View style={st.addrDotIn} /></View>
            <View style={{ flex: 1 }}>
              {looking ? <Text style={st.addrName}>Finding the address...</Text> : <Text style={st.addrName} numberOfLines={1}>{info.name || 'Pinned spot'}</Text>}
              {!looking && info.address ? <Text style={st.addr} numberOfLines={2}>{info.address}</Text> : null}
            </View>
          </View>

          <TouchableOpacity onPress={confirm} disabled={!center || looking} style={[st.go, (!center || looking) && { opacity: 0.5 }]} accessibilityRole="button">
            <Text style={st.goText}>Use this place</Text>
          </TouchableOpacity>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  mapArea: { flex: 1, backgroundColor: colors.tint },
  loading: { alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 8, color: colors.muted },
  pinWrap: { position: 'absolute', left: '50%', top: '50%', marginLeft: -18, marginTop: -49, width: 36, alignItems: 'center' },
  pinHead: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.red, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 4, elevation: 5 },
  pinDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FFFFFF' },
  pinStick: { width: 3, height: 16, backgroundColor: colors.ink, borderRadius: 2 },
  pinShadow: { width: 14, height: 5, borderRadius: 7, backgroundColor: 'rgba(0,0,0,0.25)', marginTop: 1 },
  topBar: { position: 'absolute', left: 16, top: 8 },
  round: { width: 50, height: 50, borderRadius: 25, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 5, marginTop: 8 },
  locate: { position: 'absolute', right: 16, bottom: 18 },
  hintOnMap: { position: 'absolute', alignSelf: 'center', bottom: 30, fontSize: 12, fontWeight: '700', color: colors.ink, backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, overflow: 'hidden' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, marginTop: -22, paddingHorizontal: 20, paddingTop: 18 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: colors.ink },
  change: { borderWidth: 1.5, borderColor: colors.lineStrong, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 8 },
  changeText: { fontSize: 15, fontWeight: '700', color: colors.ink },
  addrCard: { flexDirection: 'row', alignItems: 'flex-start', borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.tintQuiet, borderRadius: 18, padding: 14, marginTop: 14 },
  addrDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 5, borderColor: colors.red, marginRight: 14, marginTop: 2, alignItems: 'center', justifyContent: 'center' },
  addrDotIn: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
  addrName: { fontSize: 17, fontWeight: '800', color: colors.ink },
  addr: { fontSize: 14, color: colors.inkSoft, marginTop: 3, lineHeight: 19 },
  saveHead: { flexDirection: 'row', alignItems: 'center', marginTop: 18 },
  saveTitle: { fontSize: 16, fontWeight: '800', color: colors.ink, marginRight: 12 },
  saveLine: { flex: 1, height: 1, backgroundColor: colors.line },
  labels: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12 },
  label: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, marginRight: 8, marginBottom: 8 },
  labelOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  labelText: { marginLeft: 6, fontSize: 15, fontWeight: '700', color: colors.ink },
  newName: { borderWidth: 1.5, borderColor: colors.pink, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, color: colors.ink, marginBottom: 4 },
  go: { backgroundColor: colors.pink, borderRadius: 999, paddingVertical: 17, alignItems: 'center', marginTop: 14, marginBottom: 12 },
  goText: { fontSize: 17, fontWeight: '800', color: '#FFFFFF'},
});
