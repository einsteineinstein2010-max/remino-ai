import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Blur from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { barTheme, colors, isDark, themeFlags } from './theme';

// ------------------------------------------------------------ blur target
// Android only blurs what is inside a BlurTargetView. Main.js wraps every tab's screen in
// one (see BlurScreen) and the bar blurs whichever tab is open. Older expo-blur versions
// without BlurTargetView simply get a frosted, see-through bar instead of a real blur.
const BlurTargetView = Blur.BlurTargetView || View;
const targets = {};
const listeners = new Set();
let active = null;

export function BlurScreen({ name, children }) {
  const ref = useRef(null);
  useEffect(() => {
    targets[name] = ref;
    if (active === name) listeners.forEach((l) => l(ref));
  }, [name]);
  return <BlurTargetView ref={ref} style={{ flex: 1 }}>{children}</BlurTargetView>;
}

function useTarget(name) {
  const [t, setT] = useState(targets[name] || null);
  useEffect(() => {
    active = name;
    setT(targets[name] || null);
    listeners.add(setT);
    return () => listeners.delete(setT);
  }, [name]);
  return t;
}

// ------------------------------------------------------------------ glass
// Indigo theme: a dark navy glass pill with white icons; the open tab pops into a violet bubble.
const NAVY = { tint: 'rgba(24,21,66,0.84)', edge: 'rgba(255,255,255,0.16)', sheen: ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0.05)'], bubble: colors.pink, icon: 'rgba(255,255,255,0.78)', label: 'rgba(255,255,255,0.72)', on: '#FFFFFF', bubbleIcon: '#FFFFFF', bubbleEdge: 'rgba(255,255,255,0.55)' };
const GLASS = barTheme ? { ...NAVY, edge: 'rgba(255,255,255,0.10)', ...barTheme } : themeFlags.navyBar ? NAVY : isDark
  ? { tint: 'rgba(24,18,28,0.55)', edge: 'rgba(255,255,255,0.20)', sheen: ['rgba(255,255,255,0.16)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0.06)'], bubble: 'rgba(58,46,66,0.96)', icon: '#F6EEF8', label: '#D9CEDF', on: colors.ink, bubbleIcon: colors.pink, bubbleEdge: 'rgba(255,255,255,0.20)' }
  : { tint: 'rgba(255,255,255,0.42)', edge: 'rgba(255,255,255,0.85)', sheen: ['rgba(255,255,255,0.75)', 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0.30)'], bubble: 'rgba(255,255,255,0.94)', icon: colors.ink, label: colors.inkSoft, on: colors.ink, bubbleIcon: colors.pink, bubbleEdge: 'rgba(255,255,255,0.85)' };

function Glass({ target, radius, style }) {
  const blurProps = Platform.OS === 'android'
    ? (target ? { blurTarget: target, blurMethod: 'dimezisBlurViewSdk31Plus' } : {})
    : {};
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }, style]}>
      {Blur.BlurView ? <Blur.BlurView intensity={45} tint={isDark || themeFlags.navyBar ? 'dark' : 'light'} style={StyleSheet.absoluteFill} {...blurProps} /> : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: GLASS.tint }]} />
      <LinearGradient colors={GLASS.sheen} locations={[0, 0.55, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 1.3, borderColor: GLASS.edge }]} />
    </View>
  );
}

// ------------------------------------------------------------------- item
function TabItem({ label, icon, focused, onPress }) {
  const a = useRef(new Animated.Value(focused ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(a, { toValue: focused ? 1 : 0, useNativeDriver: true, friction: 6, tension: 140 }).start();
  }, [focused, a]);
  const lift = a.interpolate({ inputRange: [0, 1], outputRange: [6, -24] });
  const pop = a.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.4, 1.12, 1] });
  const fade = a.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={st.item} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label}>
      <View style={st.iconArea}>
        <Animated.View style={{ opacity: fade }}>
          <Ionicons name={`${icon}-outline`} size={22} color={GLASS.icon} />
        </Animated.View>
        <Animated.View pointerEvents="none" style={[st.bubble, { opacity: a, transform: [{ translateY: lift }, { scale: pop }] }]}>
          <LinearGradient colors={GLASS.sheen} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 28 }]} />
          <Ionicons name={icon} size={24} color={GLASS.bubbleIcon} />
        </Animated.View>
      </View>
      <Text style={[st.label, focused && st.labelOn]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

/**
 * Liquid-glass tab bar. The open tab's icon pops up into a glass bubble above the bar.
 * `labels` renames tabs ({ MyLife: 'My Life' }); routes in `hidden` get no button.
 */
export default function GlassTabBar({ state, navigation, icons, labels = {}, hidden = [] }) {
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index].name;
  const target = useTarget(current);
  return (
    <View pointerEvents="box-none" style={[st.wrap, { bottom: Math.max(insets.bottom, 8) + 6 }]}>
      <View style={st.bar}>
        <Glass target={target} radius={32} />
        {state.routes.map((route, i) => {
          if (hidden.includes(route.name)) return null;
          const focused = state.index === i;
          const press = () => {
            const e = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !e.defaultPrevented) navigation.navigate(route.name);
          };
          return <TabItem key={route.key} label={labels[route.name] || route.name} icon={icons[route.name] || 'ellipse'} focused={focused} onPress={press} />;
        })}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12 },
  bar: {
    flexDirection: 'row', height: 66, borderRadius: 32, paddingHorizontal: 4,
    shadowColor: isDark || themeFlags.navyBar ? '#0B0A2A' : '#5A2045', shadowOpacity: isDark ? 0.5 : themeFlags.navyBar ? 0.32 : 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 10 },
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 4 },
  iconArea: { height: 28, width: 56, alignItems: 'center', justifyContent: 'center' },
  bubble: {
    position: 'absolute', width: 56, height: 56, borderRadius: 28, backgroundColor: GLASS.bubble,
    borderWidth: 1.5, borderColor: GLASS.bubbleEdge, alignItems: 'center', justifyContent: 'center',
    shadowColor: isDark ? '#000000' : '#5A2045', shadowOpacity: 0.28, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  label: { fontSize: 11, fontWeight: '600', color: GLASS.label, marginTop: 3 },
  labelOn: { fontSize: 12, fontWeight: '800', color: GLASS.on },
});
