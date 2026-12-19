import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Pill, s } from './components';
import PlaceSearch from './PlaceSearch';
import MapPicker from './MapPicker';
import { loadPlaces } from './places';
import { colors } from './theme';

const RADII = [[100, 'Very close'], [200, 'Nearby'], [500, 'Same area']];

/**
 * Choose where a reminder should fire: search a shop or place, tap one of your saved
 * places, or use where you are now (inside the search screen).
 * value: { name, address, lat, lng, radius_m, trigger } or null. onChange gets the same shape (or null).
 */
export default function PlacePicker({ value, onChange, removable }) {
  const [places, setPlaces] = useState([]);
  const [searching, setSearching] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  useEffect(() => { loadPlaces().then(setPlaces); }, [searching]);

  const pick = (p) => onChange({
    name: p.name.slice(0, 60), address: (p.address || '').slice(0, 160) || null, lat: p.lat, lng: p.lng,
    radius_m: (value && value.radius_m) || 200, trigger: (value && value.trigger) || 'arrive',
  });

  return (
    <View>
      {value ? (
        <View style={local.chosen}>
          <View style={local.pin}><Ionicons name="location" size={20} color="#FFFFFF" /></View>
          <View style={{ flex: 1 }}>
            <Text style={local.name} numberOfLines={1}>{value.name}</Text>
            {value.address ? <Text style={local.addr} numberOfLines={2}>{value.address}</Text> : null}
          </View>
          <TouchableOpacity onPress={() => setMapOpen(true)} style={local.mapBtn} accessibilityRole="button" accessibilityLabel={`Show ${value.name} on the map`}>
            <Ionicons name="map-outline" size={18} color={colors.pinkDeep} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSearching(true)} style={local.change} accessibilityRole="button" accessibilityLabel="Change place">
            <Text style={local.changeText}>Change</Text>
          </TouchableOpacity>
          {removable ? (
            <TouchableOpacity onPress={() => onChange(null)} accessibilityRole="button" accessibilityLabel="Remove place" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={20} color={colors.muted} />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <TouchableOpacity style={local.search} onPress={() => setSearching(true)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Search a shop or place">
          <Ionicons name="search" size={18} color={colors.muted} />
          <Text style={local.searchText}>Search a shop or place</Text>
          <Ionicons name="location-outline" size={18} color={colors.pink} />
        </TouchableOpacity>
      )}

      {!value && places.length ? (
        <>
          <Text style={s.fieldLabel}>Your places</Text>
          <View style={s.quickRow}>
            {places.map((p) => <Pill key={p.name} small icon="heart" label={p.name} onPress={() => pick(p)} />)}
          </View>
        </>
      ) : null}

      {value ? (
        <>
          <Text style={[s.fieldLabel, { marginTop: 10 }]}>Remind me when I</Text>
          <View style={s.quickRow}>
            <Pill small label="Arrive" active={value.trigger !== 'leave'} onPress={() => onChange({ ...value, trigger: 'arrive' })} />
            <Pill small label="Leave" active={value.trigger === 'leave'} onPress={() => onChange({ ...value, trigger: 'leave' })} />
          </View>
          <Text style={s.fieldLabel}>How close</Text>
          <View style={s.quickRow}>
            {RADII.map(([m, label]) => (
              <Pill key={m} small label={`${label} (${m} m)`} active={(value.radius_m || 200) === m} onPress={() => onChange({ ...value, radius_m: m })} />
            ))}
          </View>
        </>
      ) : null}

      <MapPicker
        visible={mapOpen}
        place={value}
        onClose={() => setMapOpen(false)}
        onSearch={() => { setMapOpen(false); setSearching(true); }}
        onConfirm={(p) => { setMapOpen(false); pick(p); loadPlaces().then(setPlaces); }}
      />
      <PlaceSearch visible={searching} onClose={() => setSearching(false)} onPick={(p) => { setSearching(false); pick(p); }} />
    </View>
  );
}

const local = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.tintQuiet, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 14, marginBottom: 12, borderWidth: 1.5, borderColor: colors.line },
  searchText: { flex: 1, marginLeft: 10, fontSize: 15, color: colors.muted, fontWeight: '600' },
  chosen: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.pinkSoft, borderRadius: 18, padding: 12 },
  pin: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  name: { fontSize: 16, fontWeight: '800', color: colors.ink },
  addr: { fontSize: 13, color: colors.inkSoft, marginTop: 2 },
  change: { paddingHorizontal: 10, paddingVertical: 6 },
  mapBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  changeText: { fontSize: 14, fontWeight: '800', color: colors.pinkDeep },
});
