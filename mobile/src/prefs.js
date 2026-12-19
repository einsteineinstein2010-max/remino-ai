// Look-and-feel choices kept on this phone: colour theme, dark mode, 24-hour clock.
// App.js loads them BEFORE any screen is loaded, so every style is built with the right colours.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DevSettings } from 'react-native';
import * as Updates from 'expo-updates';

const KEY = 'remino.prefs.v1';
export const DEFAULT_PREFS = { theme: 'default', dark: false, h24: false, tone: 'default', alarmTone: 'beep' };

export async function loadPrefs() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const p = { ...DEFAULT_PREFS, ...(raw ? JSON.parse(raw) : {}) };
    // v0.20: everyone moves to the new Remino design once (they can pick another theme later).
    if (!p.v20) {
      p.theme = 'default';
      p.v20 = true;
      try { await AsyncStorage.setItem(KEY, JSON.stringify(p)); } catch {}
    }
    return p;
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function currentPrefs() {
  return global.__REMINO_PREFS || DEFAULT_PREFS;
}

/** Saves a change. Colour changes need a restart (returns true when one was started). */
export async function setPref(changes, restart = false) {
  const next = { ...currentPrefs(), ...changes };
  global.__REMINO_PREFS = next;
  try { await AsyncStorage.setItem(KEY, JSON.stringify(next)); } catch {}
  if (restart) {
    // In Expo Go / development, DevSettings reloads the app. In the installed app (APK)
    // DevSettings does nothing at all, which is why themes and dark mode did not change
    // there: expo-updates can restart a release build.
    if (__DEV__) {
      try { DevSettings.reload(); return true; } catch {}
    }
    try {
      await Updates.reloadAsync();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
