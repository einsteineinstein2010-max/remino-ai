import React, { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from './theme';

const KNOB = 52;
const PAD = 5;

/**
 * "Swipe to give" slider (like a payment app's swipe-to-send).
 * state: 'idle' | 'busy' | 'done'. onComplete() runs when the knob is dragged past 80%.
 * Screen readers can activate it with a double-tap (accessibilityActions).
 */
export default function SwipeButton({ label, busyLabel, doneLabel, disabled, disabledLabel, state = 'idle', onComplete }) {
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const max = Math.max(0, width - KNOB - PAD * 2);
  const maxRef = useRef(0);
  maxRef.current = max;
  const live = useRef({ disabled, state, onComplete });
  live.current = { disabled, state, onComplete };

  useEffect(() => {
    if (state === 'idle') Animated.spring(x, { toValue: 0, useNativeDriver: false, friction: 7 }).start();
    else Animated.timing(x, { toValue: maxRef.current, duration: 180, useNativeDriver: false }).start();
  }, [state, x]);

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => !live.current.disabled && live.current.state === 'idle',
    onMoveShouldSetPanResponder: (_, g) => !live.current.disabled && live.current.state === 'idle' && Math.abs(g.dx) > 4,
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => x.setValue(Math.min(Math.max(0, g.dx), maxRef.current)),
    onPanResponderRelease: (_, g) => {
      if (g.dx > maxRef.current * 0.8) {
        Animated.timing(x, { toValue: maxRef.current, duration: 120, useNativeDriver: false }).start();
        live.current.onComplete && live.current.onComplete();
      } else {
        Animated.spring(x, { toValue: 0, useNativeDriver: false, friction: 6 }).start();
      }
    },
  })).current;

  const off = disabled && state === 'idle';
  const fill = x.interpolate({ inputRange: [0, Math.max(1, max)], outputRange: [KNOB + PAD * 2, Math.max(KNOB + PAD * 2, width)], extrapolate: 'clamp' });
  const textFade = x.interpolate({ inputRange: [0, Math.max(1, max * 0.6)], outputRange: [1, 0], extrapolate: 'clamp' });
  const text = off ? disabledLabel : state === 'busy' ? busyLabel : state === 'done' ? doneLabel : label;

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[st.track, off ? st.trackOff : null, state === 'done' ? st.trackDone : null]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={text}
      accessibilityState={{ disabled: off }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={() => { if (!off && state === 'idle' && onComplete) onComplete(); }}
    >
      {!off && state === 'idle' ? <Animated.View style={[st.fill, { width: fill }]} /> : null}
      <Animated.Text style={[st.label, off && st.labelOff, { opacity: state === 'idle' && !off ? textFade : 1 }, state !== 'idle' && { paddingLeft: 0, paddingRight: KNOB }]} numberOfLines={1}>
        {text}
      </Animated.Text>
      <Animated.View {...pan.panHandlers} style={[st.knob, off && st.knobOff, { transform: [{ translateX: x }] }]}>
        <Ionicons name={state === 'done' ? 'checkmark' : 'arrow-forward'} size={22} color={off ? colors.faint : state === 'done' ? colors.ok : colors.inverse} />
      </Animated.View>
    </View>
  );
}

const st = StyleSheet.create({
  track: { height: KNOB + PAD * 2, borderRadius: 999, backgroundColor: colors.inverse, justifyContent: 'center', overflow: 'hidden' },
  trackOff: { backgroundColor: colors.tint },
  trackDone: { backgroundColor: colors.inverse },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 999, backgroundColor: colors.pink },
  label: { color: colors.onInverse, fontSize: 16, fontWeight: '700', textAlign: 'center', paddingLeft: KNOB },
  labelOff: { color: colors.muted, fontWeight: '600' },
  knob: { position: 'absolute', left: PAD, top: PAD, width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: colors.onInverse, alignItems: 'center', justifyContent: 'center' },
  knobOff: { backgroundColor: colors.surface },
});
