// Smart Location: reminders that fire when you reach (or leave) a place.
//
// How it works in Expo Go: while Remino is open, the phone's position is checked about
// every 30 seconds (and each time you come back to the app). When you cross into a
// place's circle, a notification appears. Checking while the app is fully closed needs
// "background location", which Expo Go on Android does not offer; that needs a
// development build of the app (a later step).
//
// Saved places (Home, College, the shop) live on this phone only. Each reminder keeps
// its own copy of the place, so reminders still work after signing in on another phone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { notifyNow } from './notifications';

const PLACES_KEY = 'remino.places.v1';
const STATE_KEY = 'remino.placeState.v1';

/** Distance in metres between two lat/lng points (haversine). */
export function distanceM(a, b) {
  const R = 6371000;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ------------------------------------------------------------- saved places
export async function loadPlaces() {
  try {
    const raw = await AsyncStorage.getItem(PLACES_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function savePlace(place) {
  const list = await loadPlaces();
  const next = [...list.filter((p) => p.name.toLowerCase() !== place.name.toLowerCase()), place];
  await AsyncStorage.setItem(PLACES_KEY, JSON.stringify(next));
  return next;
}

export async function deletePlace(name) {
  const next = (await loadPlaces()).filter((p) => p.name !== name);
  await AsyncStorage.setItem(PLACES_KEY, JSON.stringify(next));
  return next;
}

// ------------------------------------------------- recent searches (this phone only)
const RECENT_KEY = 'remino.placeRecent.v1';

export async function loadRecent() {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(RECENT_KEY)) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function addRecent(place) {
  const same = (p) => p.name === place.name && Math.abs(p.lat - place.lat) < 1e-4 && Math.abs(p.lng - place.lng) < 1e-4;
  const next = [place, ...(await loadRecent()).filter((p) => !same(p))].slice(0, 8);
  try { await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch {}
  return next;
}

/** Fast, rough position for showing distances: last known fix if there is one. Never throws. */
export async function roughPosition() {
  try {
    if (!(await hasPermission()) && !(await askPermission())) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 });
    const pos = last || (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : null;
  } catch {
    return null;
  }
}

/** "350 m", "3.7 km", "11 km". */
/**
 * Name of the spot at a position, for the map pin. Asks the server first (shop, hostel and
 * school names from OpenStreetMap), then the phone's own geocoder (street and area names).
 * Returns { name, address } or null when nothing is known.
 */
export async function nameHere(p, askServer) {
  try {
    const hit = askServer ? await askServer(p) : null;
    if (hit && hit.name) return { name: hit.name, address: hit.address || '' };
  } catch {}
  try {
    const list = await Location.reverseGeocodeAsync({ latitude: p.lat, longitude: p.lng });
    const a = list && list[0];
    if (a) {
      const street = [a.streetNumber, a.street].filter(Boolean).join(' ');
      const isNumber = (x) => !x || /^[0-9\s/-]+$/.test(x);
      const name = (!isNumber(a.name) && a.name) || street || a.district || a.subregion || a.city;
      if (name) {
        const rest = [street, a.district, a.city, a.region].filter((x, i, all) => x && x !== name && all.indexOf(x) === i);
        return { name, address: rest.join(', ') };
      }
    }
  } catch {}
  return null;
}

export function fmtDistance(m) {
  if (m === null || m === undefined) return '';
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return m < 10000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`;
}

// ---------------------------------------------------------------- location
export async function hasPermission() {
  try {
    return (await Location.getForegroundPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

export async function askPermission() {
  const r = await Location.requestForegroundPermissionsAsync();
  return r.granted;
}

/** Where the phone is now: { lat, lng, accuracy }. Asks for permission if needed. */
export async function currentPosition() {
  if (!(await hasPermission()) && !(await askPermission())) {
    throw new Error('Location permission is off. Allow it in the phone settings for Remino (Expo Go).');
  }
  const servicesOn = await Location.hasServicesEnabledAsync();
  if (!servicesOn) throw new Error('Turn on Location (GPS) in the phone quick settings, then try again.');
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
}

// --------------------------------------------------------------- watching
let inside = null; // { [reminderId]: true | false }, remembered between app starts

async function loadState() {
  if (inside) return inside;
  try {
    inside = JSON.parse((await AsyncStorage.getItem(STATE_KEY)) || '{}') || {};
  } catch {
    inside = {};
  }
  return inside;
}

/**
 * Compares a position with every pending place reminder and notifies on a change:
 * arriving (outside -> inside) or leaving (inside -> outside). A reminder you are already
 * at the first time it is checked counts as an arrival, so "buy milk at the shop" still
 * fires if you open the app while standing in the shop.
 * Returns the reminders that fired (used by tests and the Smart Location screen).
 */
export async function checkPosition(pos, reminders) {
  const state = await loadState();
  const fired = [];
  for (const r of reminders) {
    if (r.status !== 'pending' || !r.place) continue;
    const isIn = distanceM(pos, r.place) <= (r.place.radius_m || 150) + Math.min(pos.accuracy || 0, 100);
    const was = state[r.id];
    const trigger = r.place.trigger || 'arrive';
    if (trigger === 'arrive' && isIn && was !== true) fired.push(r);
    if (trigger === 'leave' && !isIn && was === true) fired.push(r);
    state[r.id] = isIn;
  }
  try { await AsyncStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch {}
  for (const r of fired) {
    const verb = (r.place.trigger || 'arrive') === 'leave' ? 'You left' : 'You are at';
    try { await notifyNow(r.title, `${verb} ${r.place.name}`, { id: r.id }); } catch {}
  }
  return fired;
}

/**
 * Starts watching while the app is open. Returns a stop() function.
 * Does nothing (and asks nothing) until location permission has been given once,
 * which happens when the person saves their first place.
 */
export async function startWatching(getReminders) {
  if (!(await hasPermission())) return () => {};
  if (!getReminders().some((r) => r.place && r.status === 'pending')) return () => {};
  let sub = null;
  try {
    sub = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.Balanced, timeInterval: 30000, distanceInterval: 40 },
      (p) => {
        checkPosition({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }, getReminders()).catch(() => {});
      }
    );
  } catch {
    return () => {};
  }
  return () => { try { sub && sub.remove(); } catch {} };
}

/** One check right now (used when the app comes back to the screen). */
export async function checkNow(reminders) {
  if (!(await hasPermission())) return [];
  if (!reminders.some((r) => r.place && r.status === 'pending')) return [];
  try {
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return await checkPosition({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }, reminders);
  } catch {
    return [];
  }
}
