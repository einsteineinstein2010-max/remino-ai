// Remino design font: Plus Jakarta Sans. It is built into the APK by the expo-font plugin in
// app.json (one family, five weights, so fontWeight picks Regular...ExtraBold by itself).
// Every StyleSheet style that sets text size or weight gets the family, unless it names its own
// font (for example the serif themes). This file must load before any screen (see Main.js).
// In Expo Go the font is not built in, and Android quietly uses the normal system font.
import { StyleSheet } from 'react-native';

export const FONT_FAMILY = 'PlusJakartaSans';

const create = StyleSheet.create;
StyleSheet.create = (styles) => {
  const out = {};
  Object.keys(styles).forEach((k) => {
    const v = styles[k];
    const isText = v && typeof v === 'object' && (v.fontSize != null || v.fontWeight != null);
    out[k] = isText && !v.fontFamily ? { ...v, fontFamily: FONT_FAMILY } : v;
  });
  return create(out);
};
