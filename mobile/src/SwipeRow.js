import React, { useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from './theme';

const OPEN = 88; // how far the row rests when the delete button is showing

/**
 * Swipe a row from left to right to delete it. A short swipe leaves the red delete
 * button showing; a long swipe (past 45%) deletes straight away.
 * Screen readers get a "Delete" action instead of the gesture.
 */
export default function SwipeRow({ children, onDelete, label = 'item' }) {
  const x = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  const w = useRef(0);
  w.current = width;
  const offset = useRef(0);
  const del = useRef(onDelete);
  del.current = onDelete;

  const settle = (to, then) => {
    offset.current = to;
    Animated.spring(x, { toValue: to, useNativeDriver: false, friction: 8, tension: 90 }).start(then);
  };
  const remove = () => {
    Animated.timing(x, { toValue: w.current || 400, duration: 160, useNativeDriver: false }).start(() => {
      del.current && del.current();
      x.setValue(0);
      offset.current = 0;
    });
  };

  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 2 && (g.dx > 0 || offset.current > 0),
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => x.setValue(Math.max(0, offset.current + g.dx)),
    onPanResponderRelease: (_, g) => {
      const at = offset.current + g.dx;
      if (w.current && at > w.current * 0.45) remove();
      else if (at > OPEN * 0.6) settle(OPEN);
      else settle(0);
    },
    onPanResponderTerminate: () => settle(0),
  })).current;

  const reveal = x.interpolate({ inputRange: [0, 30, OPEN], outputRange: [0, 0.6, 1], extrapolate: 'clamp' });

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={st.wrap}
      accessible={false}
    >
      <Animated.View style={[st.under, { opacity: reveal }]}>
        <TouchableOpacity onPress={remove} style={st.delBtn} accessibilityRole="button" accessibilityLabel={`Delete ${label}`}>
          <Ionicons name="trash" size={22} color="#FFFFFF" />
          <Text style={st.delText}>Delete</Text>
        </TouchableOpacity>
      </Animated.View>
      <Animated.View
        {...pan.panHandlers}
        style={[st.front, { transform: [{ translateX: x }] }]}
        accessibilityActions={[{ name: 'delete', label: 'Delete' }]}
        onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'delete') remove(); }}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { overflow: 'hidden' },
  under: { position: 'absolute', left: 0, top: 0, bottom: 0, right: 0, backgroundColor: colors.red, justifyContent: 'center' },
  delBtn: { width: OPEN, height: '100%', alignItems: 'center', justifyContent: 'center' },
  delText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', marginTop: 2 },
  front: { backgroundColor: colors.surface },
});
