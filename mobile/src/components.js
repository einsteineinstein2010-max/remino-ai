import React, { useEffect, useRef, useState } from 'react';
import { Image, Keyboard, LayoutAnimation, Linking, Modal, PanResponder, Platform, ScrollView, StatusBar, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { categoryMeta, colors, fonts, radius, tileTone } from './theme';
import { currentPrefs } from './prefs';
import { isRoutine, routineSpan } from './routines';
import { useApp } from './AppContext';
import { api } from './api';
import { isPayment, payAmount, readAmount, rupeesExact } from './money';
import SwipeRow from './SwipeRow';

// Room left at the bottom of every scrolling screen so the floating tab bar never covers content.
export const BOTTOM_SPACE = 120;

// ------------------------------------------------------------------ dates
const DAY = 86400000;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const parse = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
};
const hasTime = (iso) => /T\d\d:\d\d/.test(iso) && !/T00:00(:00)?(\.0+)?$/.test(iso);
const pad = (n) => String(n).padStart(2, '0');

/** Whole calendar days from today to the date (negative = past). */
export function dayDiff(iso) {
  const d = parse(iso);
  return d ? Math.round((startOfDay(d) - startOfDay(new Date())) / DAY) : null;
}

/** "Tue 25 Nov, 10:00 AM" (year added only when it is not this year). */
export function fmtDate(iso) {
  const d = parse(iso);
  if (!d) return 'No date';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const date = d.toLocaleDateString('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }),
  });
  return hasTime(iso) ? `${date}, ${fmtTime(iso)}` : date;
}

/** "5:00 pm", or "17:00" when 24-hour time is on in Profile. */
export function fmtTime(iso) {
  const d = parse(iso);
  return d ? fmtClock(d.getHours(), d.getMinutes()) : '';
}

export function fmtClock(h, m) {
  if (currentPrefs().h24) return `${pad(h)}:${pad(m)}`;
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'am' : 'pm'}`;
}

/** "17:30" -> "5:30 pm" (or "17:30" with 24-hour time). */
export function fmtHHMM(hhmm) {
  const [h, m] = (hhmm || '0:0').split(':').map(Number);
  return fmtClock(h, m);
}

/** "Tuesday, 10:00 AM" for rows (the tile already shows the day and month). */
function fmtWhen(iso) {
  const d = parse(iso);
  if (!d) return 'No date set';
  const day = d.toLocaleDateString('en-IN', { weekday: 'long' });
  return hasTime(iso) ? `${day}, ${fmtTime(iso)}` : day;
}

export function relativeDay(iso) {
  const n = dayDiff(iso);
  if (n === null) return '';
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 0 ? `In ${n} days` : `${-n} days ago`;
}

export function urgencyOf(r) {
  if (r.status === 'done') return 'done';
  if (r.recurrence) return 'soon';
  const n = dayDiff(r.due_at);
  if (n === null) return 'later';
  if (n < 0) return 'overdue';
  if (n === 0) return 'today';
  return n <= 7 ? 'soon' : 'later';
}

/** Accepts YYYY-MM-DD or YYYY-MM-DD HH:MM (24h). Returns an ISO string, or null if invalid. */
export function parseDateInput(text) {
  const m = (text || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (!m) return null;
  const [, y, mo, d, h = '9', mi = '00'] = m;
  const date = new Date(+y, +mo - 1, +d, +h, +mi);
  if (date.getMonth() !== +mo - 1 || date.getDate() !== +d || +h > 23) return null;
  return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${mi}:00`;
}

/** Date object -> the "YYYY-MM-DD HH:MM" text used by date fields. */
export function toInput(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// -------------------------------------------------------------- structure
export function Backdrop() {
  return (
    <LinearGradient
      colors={[colors.blush, colors.paper, colors.lilac]}
      start={{ x: 0.1, y: 0 }}
      end={{ x: 0.9, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
  );
}

export function Screen({ children, style }) {
  // SafeAreaView keeps titles clear of the status bar and camera cut-out.
  return (
    <View style={{ flex: 1, backgroundColor: colors.paper }}>
      <Backdrop />
      <SafeAreaView edges={['top']} style={[{ flex: 1 }, style]}>{children}</SafeAreaView>
    </View>
  );
}

export function Header({ title, subtitle, right, flush }) {
  // flush: the screen's content already has side padding, so the header adds none.
  return (
    <View style={[s.header, flush && { paddingHorizontal: 0 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={[s.h1, { flex: 1 }]}>{title}</Text>
        {right || null}
      </View>
      {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

/** Back button + title, for pages inside a tab (My Life sections, Create flows). */
export function TopBar({ title, onBack, right }) {
  return (
    <View style={s.topBar}>
      <IconButton icon="chevron-back" onPress={onBack} label="Back" />
      <Text style={s.topTitle} numberOfLines={1}>{title}</Text>
      {right || <View style={{ width: 46 }} />}
    </View>
  );
}

export function IconButton({ icon, onPress, label, dark, size = 46, style }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      style={[s.iconBtn, { width: size, height: size, borderRadius: size / 2 }, dark && { backgroundColor: colors.inverse, borderColor: colors.inverse }, style]}
    >
      <Ionicons name={icon} size={size * 0.46} color={dark ? colors.onInverse : colors.ink} />
    </TouchableOpacity>
  );
}

/**
 * Section heading. With onToggle the whole heading folds the section away and back
 * (a chevron shows which way); `collapsed` says whether it is folded now.
 */
export function SectionTitle({ children, count, tone, action, onAction, collapsed, onToggle }) {
  const inner = (
    <>
      <Text style={[s.sectionTitle, tone ? { color: tone } : null]}>{children}</Text>
      {count !== undefined ? <Text style={[s.sectionCount, tone ? { color: tone } : null]}>{count}</Text> : null}
      <View style={{ flex: 1 }} />
      {action ? (
        <TouchableOpacity onPress={onAction} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button">
          <Text style={s.sectionAction}>{action}</Text>
        </TouchableOpacity>
      ) : null}
      {onToggle ? <Ionicons name={collapsed ? 'chevron-down' : 'chevron-up'} size={20} color={colors.muted} style={{ marginLeft: 12 }} /> : null}
    </>
  );
  if (!onToggle) return <View style={s.sectionRow}>{inner}</View>;
  return (
    <TouchableOpacity
      onPress={onToggle}
      activeOpacity={0.7}
      style={s.sectionRow}
      accessibilityRole="button"
      accessibilityState={{ expanded: !collapsed }}
      accessibilityLabel={`${typeof children === 'string' ? children : 'Section'}${count !== undefined ? `, ${count}` : ''}. ${collapsed ? 'Show' : 'Hide'}`}
    >
      {inner}
    </TouchableOpacity>
  );
}

/** A quiet last row inside a Panel: "3 more in Timeline". */
export function PanelLink({ text, onPress, icon = 'chevron-forward' }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={s.panelLink} accessibilityRole="button">
      <Text style={s.panelLinkText}>{text}</Text>
      <Ionicons name={icon} size={16} color={colors.pinkDeep} />
    </TouchableOpacity>
  );
}

/** A grouped list: rows share one rounded container, separated by hairlines. `inset`: where hairlines start. */
export function Panel({ children, style, inset }) {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[s.panel, style]}>
      {items.map((c, i) => (
        <View key={c.key != null ? c.key : i}>
          {i > 0 ? <View style={[s.divider, inset !== undefined && { marginLeft: inset }]} /> : null}
          {c}
        </View>
      ))}
    </View>
  );
}

export function Card({ children, style }) {
  return <View style={[s.cardBox, style]}>{children}</View>;
}

export function Banner({ text, tone = 'warn' }) {
  const info = tone === 'info';
  return (
    <View style={[s.banner, info ? s.bannerInfo : s.bannerWarn]}>
      <Ionicons name={info ? 'information-circle-outline' : 'alert-circle-outline'} size={20} color={info ? colors.lavender : colors.amber} />
      <Text style={s.bannerText}>{text}</Text>
    </View>
  );
}

export function Empty({ text, title, icon = 'checkmark-done-outline', action, onAction }) {
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}>
        <Ionicons name={icon} size={26} color={colors.pinkDeep} />
      </View>
      {title ? <Text style={s.emptyTitle}>{title}</Text> : null}
      <Text style={s.emptyText}>{text}</Text>
      {action ? <Button small title={action} onPress={onAction} style={{ marginTop: 14, alignSelf: 'center' }} /> : null}
    </View>
  );
}

/** Icon + title + hint + chevron. Used for menus (Create, My Life, Settings). */
export function MenuRow({ icon, title, hint, onPress, tone = colors.pinkSoft, iconColor = colors.pinkDeep, right }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} accessibilityRole="button" style={s.menuRow}>
      <View style={[s.menuIcon, { backgroundColor: tone }]}>
        <Ionicons name={icon} size={22} color={iconColor} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.menuTitle}>{title}</Text>
        {hint ? <Text style={s.menuHint}>{hint}</Text> : null}
      </View>
      {right || <Ionicons name="chevron-forward" size={20} color={colors.faint} />}
    </TouchableOpacity>
  );
}

// ---------------------------------------------------------------- controls
const BUTTONS = {
  primary: { bg: colors.pink, fg: '#FFFFFF', border: colors.pink },
  dark: { bg: colors.inverse, fg: colors.onInverse, border: colors.inverse },
  secondary: { bg: colors.surface, fg: colors.ink, border: colors.surface },
  ghost: { bg: 'transparent', fg: colors.ink, border: colors.lineStrong },
  soft: { bg: colors.pinkSoft, fg: colors.pinkDeep, border: colors.pinkSoft },
  danger: { bg: colors.redSoft, fg: colors.red, border: colors.redSoft },
};

export function Button({ title, onPress, kind = 'primary', disabled, icon, small, style }) {
  const p = BUTTONS[kind] || BUTTONS.primary;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      style={[s.btn, small && s.btnSmall, { backgroundColor: p.bg, borderColor: p.border }, disabled && { opacity: 0.5 }, style]}
    >
      {icon ? <Ionicons name={icon} size={small ? 16 : 20} color={p.fg} style={{ marginRight: 8 }} /> : null}
      <Text style={[s.btnText, small && { fontSize: 14 }, { color: p.fg }]}>{title}</Text>
    </TouchableOpacity>
  );
}

export function Pill({ label, active, onPress, icon, small }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      style={[s.pill, small && s.pillSmall, active && s.pillActive]}
    >
      {icon ? <Ionicons name={icon} size={16} color={active ? '#FFFFFF' : colors.pinkDeep} style={{ marginRight: 6 }} /> : null}
      <Text style={[s.pillText, small && { fontSize: 13 }, active && s.pillTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

/** Equal-width switch between a few views: [[key, label], ...]. Used by Timeline and Family. */
export function Segmented({ items, value, onChange, style }) {
  return (
    <View style={[s.segment, style]} accessibilityRole="tablist">
      {items.map(([key, label]) => {
        const on = value === key;
        return (
          <TouchableOpacity key={key} onPress={() => onChange(key)} style={[s.segItem, on && s.segOn]} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label}>
            <Text style={[s.segText, on && s.segTextOn]} numberOfLines={1}>{label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function Chip({ text, color = colors.muted }) {
  return (
    <View style={[s.chip, { borderColor: color }]}>
      <Text style={[s.chipText, { color }]}>{text}</Text>
    </View>
  );
}

export function Field({ label, style, ...props }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Text style={s.fieldLabel}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.faint}
        {...props}
        onFocus={(e) => { setFocus(true); if (props.onFocus) props.onFocus(e); }}
        onBlur={(e) => { setFocus(false); if (props.onBlur) props.onBlur(e); }}
        style={[s.input, focus && s.inputFocus, style]}
      />
    </View>
  );
}

/**
 * Date + time picker. Tap the date box for a calendar, the time box for a time wheel.
 * Nothing is typed. value/onChange use "YYYY-MM-DD HH:MM" text (empty = not set yet).
 */
export function DateField({ label = 'When', value, onChange, time = '09:00', quick = true }) {
  const [open, setOpen] = useState(null); // 'date' | 'time' | null
  const [h, mi] = time.split(':').map(Number);
  const cur = splitInput(value);
  const at = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(cur ? cur.h : h, cur ? cur.m : mi, 0, 0);
    return toInput(d);
  };
  const quickList = [['Today', 0], ['Tomorrow', 1], ['In 3 days', 3], ['Next week', 7]];
  const dateText = cur ? new Date(cur.y, cur.mo - 1, cur.d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', weekday: 'short' }) : 'Pick a date';
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Text style={s.fieldLabel}>{label}</Text> : null}
      {quick ? (
        <View style={s.quickRow}>
          {quickList.map(([t, n]) => <Pill key={t} small label={t} active={!!cur && value === at(n)} onPress={() => onChange(at(n))} />)}
        </View>
      ) : null}
      <View style={s.dtRow}>
        <TouchableOpacity style={[s.dtBox, { flex: 1.6 }]} onPress={() => setOpen('date')} accessibilityRole="button" accessibilityLabel={`Date: ${dateText}. Change`}>
          <Ionicons name="calendar-outline" size={18} color={colors.pinkDeep} />
          <Text style={[s.dtText, !cur && { color: colors.muted }]} numberOfLines={1}>{dateText}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.dtBox, { flex: 1, marginLeft: 10 }]} onPress={() => setOpen('time')} accessibilityRole="button" accessibilityLabel={`Time: ${cur ? fmtClock(cur.h, cur.m) : 'not set'}. Change`}>
          <Ionicons name="time-outline" size={18} color={colors.pinkDeep} />
          <Text style={[s.dtText, !cur && { color: colors.muted }]} numberOfLines={1}>{cur ? fmtClock(cur.h, cur.m) : fmtClock(h, mi)}</Text>
        </TouchableOpacity>
      </View>
      <DateTimeSheet
        visible={!!open}
        mode={open || 'date'}
        value={cur || { ...splitInput(at(0)), h, m: mi }}
        onCancel={() => setOpen(null)}
        onSave={(v) => { setOpen(null); onChange(`${v.y}-${pad(v.mo)}-${pad(v.d)} ${pad(v.h)}:${pad(v.m)}`); }}
      />
    </View>
  );
}

/** "YYYY-MM-DD HH:MM" -> { y, mo, d, h, m } or null. */
function splitInput(text) {
  const m = (text || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  return { y: +m[1], mo: +m[2], d: +m[3], h: m[4] !== undefined ? +m[4] : 9, m: m[5] !== undefined ? +m[5] : 0 };
}

const WHEEL_ITEM = 44;
const WHEEL_ROWS = 5;

/** One scrolling column of a time wheel. Snaps to a row; tapping a row also picks it. */
function Wheel({ values, index, onChange, format = (v) => v, label, width = 70 }) {
  const ref = useRef(null);
  const placed = useRef(false);
  const [live, setLive] = useState(index);
  // Start on the chosen value. onLayout covers Android, where scrolling before layout is ignored.
  const place = () => {
    if (placed.current || !ref.current) return;
    placed.current = true;
    ref.current.scrollTo({ y: index * WHEEL_ITEM, animated: false });
  };
  const pick = (i) => {
    const n = Math.max(0, Math.min(values.length - 1, i));
    setLive(n);
    if (n !== index) onChange(n);
  };
  const settle = (e) => pick(Math.round(e.nativeEvent.contentOffset.y / WHEEL_ITEM));
  return (
    <View style={{ height: WHEEL_ITEM * WHEEL_ROWS, width }} accessible accessibilityRole="adjustable" accessibilityLabel={`${label}: ${format(values[live])}`}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => { const i = live + (e.nativeEvent.actionName === 'increment' ? 1 : -1); pick(i); ref.current && ref.current.scrollTo({ y: Math.max(0, i) * WHEEL_ITEM }); }}
    >
      <ScrollView
        ref={ref}
        onLayout={place}
        contentOffset={{ x: 0, y: index * WHEEL_ITEM }}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={WHEEL_ITEM}
        decelerationRate="fast"
        onScroll={(e) => setLive(Math.max(0, Math.min(values.length - 1, Math.round(e.nativeEvent.contentOffset.y / WHEEL_ITEM))))}
        scrollEventThrottle={32}
        onMomentumScrollEnd={settle}
        onScrollEndDrag={settle}
        contentContainerStyle={{ paddingVertical: WHEEL_ITEM * 2 }}
      >
        {values.map((v, i) => {
          const dist = Math.abs(i - live);
          return (
            <TouchableOpacity key={String(v)} style={s.wheelItem} activeOpacity={0.7} onPress={() => { pick(i); ref.current && ref.current.scrollTo({ y: i * WHEEL_ITEM }); }} accessibilityLabel={`${label} ${format(v)}`}>
              <Text style={[s.wheelText, dist === 0 ? s.wheelOn : { opacity: dist === 1 ? 0.4 : 0.18 }]}>{format(v)}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const HOURS24 = Array.from({ length: 24 }, (_, i) => i);
const HOURS12 = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

/** Hour : minute wheel (with AM/PM when 24-hour time is off in Profile). */
export function TimeWheel({ h, m, onChange }) {
  const h24 = currentPrefs().h24;
  const ampm = h < 12 ? 0 : 1;
  return (
    <View style={s.wheelRow}>
      <View pointerEvents="none" style={s.wheelBand} />
      {h24 ? (
        <Wheel label="Hour" values={HOURS24} index={h} format={pad} onChange={(i) => onChange(i, m)} />
      ) : (
        <Wheel label="Hour" values={HOURS12} index={(h % 12 || 12) - 1} onChange={(i) => onChange(((i + 1) % 12) + ampm * 12, m)} />
      )}
      <Text style={s.wheelColon}>:</Text>
      <Wheel label="Minute" values={MINUTES} index={m} format={pad} onChange={(i) => onChange(h, i)} />
      {h24 ? null : (
        <Wheel label="AM or PM" values={['AM', 'PM']} index={ampm} width={64} onChange={(i) => onChange((h % 12) + i * 12, m)} />
      )}
    </View>
  );
}

/** Bottom sheet: Date | Time switch, then a calendar or a time wheel. Cancel / Save. */
export function DateTimeSheet({ visible, mode = 'date', value, onCancel, onSave, dateOnly }) {
  const [tab, setTab] = useState(mode);
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (visible) { setTab(mode); setDraft(value); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!visible || !draft) return null;
  const dayStr = `${draft.y}-${pad(draft.mo)}-${pad(draft.d)}`;
  const dateLabel = new Date(draft.y, draft.mo - 1, draft.d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'short' });
  const changed = JSON.stringify(draft) !== JSON.stringify(value);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCancel} statusBarTranslucent>
      <View style={s.sheetWrap}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onCancel} accessibilityLabel="Cancel" />
        <View style={[s.sheet, { paddingBottom: 28 }]}>
          <View style={s.sheetHandle} />
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>{tab === 'date' ? 'Date' : 'Time'}</Text>
            <TouchableOpacity onPress={onCancel} style={s.pickCancel} accessibilityRole="button"><Text style={s.pickCancelText}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => onSave(draft)} style={[s.pickSave, !changed && s.pickSaveIdle]} accessibilityRole="button">
              <Text style={[s.pickSaveText, !changed && { color: colors.muted }]}>Save</Text>
            </TouchableOpacity>
          </View>
          <View style={s.dtRow}>
            <View style={{ flex: 1.6 }}>
              <Text style={s.fieldLabel}>Date</Text>
              <TouchableOpacity style={[s.dtBox, tab === 'date' && s.dtBoxOn]} onPress={() => setTab('date')} accessibilityRole="tab" accessibilityState={{ selected: tab === 'date' }}>
                <Ionicons name="calendar-outline" size={18} color={colors.pinkDeep} />
                <Text style={s.dtText} numberOfLines={1}>{dateLabel}</Text>
              </TouchableOpacity>
            </View>
            {dateOnly ? null : <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={s.fieldLabel}>Time</Text>
              <TouchableOpacity style={[s.dtBox, tab === 'time' && s.dtBoxOn]} onPress={() => setTab('time')} accessibilityRole="tab" accessibilityState={{ selected: tab === 'time' }}>
                <Ionicons name="time-outline" size={18} color={colors.pinkDeep} />
                <Text style={s.dtText} numberOfLines={1}>{fmtClock(draft.h, draft.m)}</Text>
              </TouchableOpacity>
            </View>}
          </View>
          <View style={s.pickArea}>
            {tab === 'date' ? (
              <MonthCalendar
                plain
                initial={new Date(draft.y, draft.mo - 1, 1)}
                marked={EMPTY_SET}
                selected={dayStr}
                onSelect={(k) => { const [y, mo, d] = k.split('-').map(Number); setDraft({ ...draft, y, mo, d }); }}
              />
            ) : (
              <TimeWheel h={draft.h} m={draft.m} onChange={(hh, mm) => setDraft((x) => ({ ...x, h: hh, m: mm }))} />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}
const EMPTY_SET = new Set();

// ------------------------------------------------------------ reminder row
export function DateTile({ iso, urgency, icon }) {
  const tone = tileTone[urgency] || tileTone.later;
  const d = parse(iso);
  return (
    <View style={[s.tile, { backgroundColor: tone.bg }]}>
      {icon ? (
        <Ionicons name={icon} size={24} color={tone.fg} />
      ) : urgency === 'done' ? (
        <Ionicons name="checkmark" size={26} color={tone.fg} />
      ) : d ? (
        <>
          <Text style={[s.tileMonth, { color: tone.fg }]}>{d.toLocaleDateString('en-IN', { month: 'short' })}</Text>
          <Text style={[s.tileDay, { color: tone.fg }]}>{d.getDate()}</Text>
        </>
      ) : (
        <Ionicons name="calendar-clear-outline" size={24} color={tone.fg} />
      )}
    </View>
  );
}

/** Up to two one-line follow-ups under a Remino answer ("Do you want to see 2 undone tasks?"). */
export function AskHints({ hints, onAsk }) {
  if (!hints || !hints.length) return null;
  return (
    <View style={s.hints}>
      {hints.slice(0, 2).map((h) => (
        <TouchableOpacity key={h.question} onPress={() => onAsk(h.question)} style={s.hint} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={h.label}>
          <Ionicons name="sparkles-outline" size={15} color={colors.pinkDeep} />
          <Text style={s.hintText} numberOfLines={1}>{h.label}</Text>
          <Ionicons name="chevron-forward" size={15} color={colors.pinkDeep} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** Open a saved place in the phone's maps app (Google Maps on Android). */
export function openInMaps(place) {
  const label = encodeURIComponent(place.name || 'Place');
  const url = `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`;
  Linking.openURL(`geo:${place.lat},${place.lng}?q=${place.lat},${place.lng}(${label})`).catch(() => Linking.openURL(url).catch(() => {}));
}

/**
 * One reminder as a row. Put rows inside <Panel>. `reason` (from Radar) replaces the weekday line.
 * `tip` adds one line of advice under the row (a Remino Radar note about this same item).
 */
export function ReminderCard({ r, onDone, urgency, reason, assigneeName, onDelete, tip, onComment }) {
  const app = useApp();
  const del = onDelete || (app && app.removeReminder);
  const urg = urgency || urgencyOf(r);
  const done = r.status === 'done';
  const meta = categoryMeta[r.category] || categoryMeta.other;
  const routine = isRoutine(r);
  const daily = r.recurrence === 'FREQ=DAILY' || routine;
  const rel = reason || (done ? 'Done' : routine ? routineSpan(r, fmtHHMM) : daily ? `Every day at ${fmtTime(r.due_at)}` : relativeDay(r.due_at));
  const relColor = urg === 'overdue' ? colors.red : urg === 'today' ? colors.pinkDeep : done ? colors.ok : colors.muted;
  const [amountOpen, setAmountOpen] = useState(false);
  const [confirming, setConfirming] = useState(false); // "Mark as done?" before the tick counts
  const row = (
    <View style={[s.row, done && { opacity: 0.6 }]}>
      <DateTile iso={r.due_at} urgency={urg} icon={daily ? 'repeat' : !r.due_at && r.place ? 'location' : null} />
      <View style={s.rowBody}>
        <Text style={[s.rowTitle, done && s.struck]} numberOfLines={2}>{r.title}</Text>
        {!reason && r.due_at && !daily ? <Text style={s.rowWhen}>{fmtWhen(r.due_at)}</Text> : null}
        {rel ? <Text style={[s.rowRel, { color: relColor }]}>{rel}</Text> : null}
        {isPayment(r) ? <PayPill r={r} done={done} onEdit={app && !r.readonly ? () => setAmountOpen(true) : null} /> : null}
        <View style={s.metaRow}>
          <Ionicons name={meta.icon} size={14} color={colors.muted} />
          <Text style={s.metaText}>{meta.label}</Text>
          {r.label_type ? <Text style={s.metaText}>{r.label_type.replace('_', '-')}</Text> : null}
          {r.extra && r.extra.alarm ? (
            <View style={s.metaShared} accessibilityLabel="Rings as an alarm">
              <Ionicons name="alarm-outline" size={14} color={colors.pinkDeep} />
              <Text style={[s.metaText, { color: colors.pinkDeep }]}>Alarm</Text>
            </View>
          ) : null}
          {r.place ? (
            <TouchableOpacity style={s.metaShared} onPress={() => openInMaps(r.place)} accessibilityRole="link" accessibilityLabel={`Show ${r.place.name} on the map`} hitSlop={{ top: 8, bottom: 8 }}>
              <Ionicons name="location-outline" size={14} color={colors.lavender} />
              <Text style={[s.metaText, { color: colors.lavender, textDecorationLine: 'underline' }]}>{r.place.name}</Text>
            </TouchableOpacity>
          ) : null}
          {r.visibility === 'shared' ? (
            <View style={s.metaShared}>
              <Ionicons name="people-outline" size={14} color={colors.inkSoft} />
              <Text style={[s.metaText, { color: colors.inkSoft }]}>{assigneeName ? `For ${assigneeName}` : 'Shared'}</Text>
            </View>
          ) : null}
          {onComment ? (
            <TouchableOpacity style={s.metaShared} onPress={() => onComment(r)} hitSlop={{ top: 8, bottom: 8 }} accessibilityRole="button"
              accessibilityLabel={r.extra && r.extra.comments ? `${r.extra.comments} comments on ${r.title}` : `Comment on ${r.title}`}>
              <Ionicons name={r.extra && r.extra.comments ? 'chatbubble-ellipses' : 'chatbubble-ellipses-outline'} size={14} color={colors.pinkDeep} />
              <Text style={[s.metaText, { color: colors.pinkDeep, fontWeight: '700' }]}>{r.extra && r.extra.comments ? r.extra.comments : 'Comment'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {onComment && r.extra && r.extra.last_comment ? (
          <Text style={s.lastComment} numberOfLines={1}>"{r.extra.last_comment.text}"</Text>
        ) : null}
        {tip ? (
          <View style={s.tipRow}>
            <Ionicons name="sparkles" size={13} color={colors.pinkDeep} style={{ marginTop: 2 }} />
            <Text style={s.tipText}>{tip}</Text>
          </View>
        ) : null}
      </View>
      {onDone && !done ? (
        <TouchableOpacity
          onPress={() => setConfirming(true)}
          style={s.checkBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Mark ${r.title} as done`}
        >
          <Ionicons name="checkmark" size={20} color={colors.ok} />
        </TouchableOpacity>
      ) : null}
      {del ? (
        <TouchableOpacity
          onPress={() => del(r)}
          style={s.delBtn}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${r.title}`}
        >
          <Ionicons name="trash-outline" size={18} color={colors.red} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
  const sheet = amountOpen ? <AmountSheet r={r} onClose={() => setAmountOpen(false)} onSaved={() => app && app.reload && app.reload()} /> : null;
  const confirm = confirming ? <ConfirmDone r={r} onDone={onDone} onClose={() => setConfirming(false)} /> : null;
  // Swipe the row from left to right to delete it too.
  return (
    <>
      {del ? <SwipeRow onDelete={() => del(r)} label={r.title}>{row}</SwipeRow> : row}
      {sheet}
      {confirm}
    </>
  );
}

/** "Mark it as done?" (or "Did you pay ₹1,846?") before a tick counts, so a slip of the thumb
 *  does not hide a reminder. */
export function ConfirmDone({ r, onDone, onClose }) {
  const paying = isPayment(r) && payAmount(r) > 0;
  return (
    <ActionSheet
      visible
      title={paying ? `Did you pay ${rupeesExact(payAmount(r))}?` : 'Mark it as done?'}
      subtitle={r.title}
      onClose={onClose}
      actions={[{
        icon: 'checkmark-circle',
        label: paying ? `Yes, I paid ${rupeesExact(payAmount(r))}` : 'Yes, it is done',
        hint: r.recurrence ? 'Marks this time as done. The next one stays on your list.' : 'Moves it to Done. You can bring it back from Done.',
        onPress: () => onDone(r),
      }]}
    />
  );
}

/** "To pay ₹1,846" (or "Paid ₹1,846") on a payment reminder. Tap to add or change the amount. */
export function PayPill({ r, done, onEdit, light }) {
  const amt = payAmount(r);
  if (!amt && !onEdit) return null;
  const tone = done ? { bg: colors.okSoft, fg: colors.ok } : amt ? { bg: colors.pinkSoft, fg: colors.pinkDeep } : { bg: colors.tintQuiet, fg: colors.muted };
  const text = amt ? `${done ? 'Paid' : 'To pay'} ${rupeesExact(amt)}` : 'Add amount to pay';
  const body = (
    <View style={[s.payPill, { backgroundColor: light ? 'rgba(255,255,255,0.22)' : tone.bg }, !amt && s.payPillEmpty]}>
      <Ionicons name={done ? 'checkmark-circle' : amt ? 'cash' : 'add-circle-outline'} size={amt ? 17 : 15} color={light ? '#FFFFFF' : tone.fg} />
      <Text style={[amt ? s.payPillText : s.payPillAdd, { color: light ? '#FFFFFF' : tone.fg }]}>{text}</Text>
      {onEdit && amt ? <Ionicons name="create-outline" size={14} color={light ? '#FFFFFF' : tone.fg} style={{ marginLeft: 6, opacity: 0.7 }} /> : null}
    </View>
  );
  if (!onEdit) return body;
  return (
    <TouchableOpacity onPress={onEdit} activeOpacity={0.8} hitSlop={{ top: 6, bottom: 6 }} accessibilityRole="button"
      accessibilityLabel={amt ? `${text}. Change the amount` : `Add the amount to pay for ${r.title}`} style={{ alignSelf: 'flex-start' }}>
      {body}
    </TouchableOpacity>
  );
}

/** Small sheet to add or change how much a reminder needs paying. */
export function AmountSheet({ r, onClose, onSaved }) {
  const [text, setText] = useState(payAmount(r) ? String(payAmount(r)) : '');
  const [busy, setBusy] = useState(false);
  const save = async (clear) => {
    const n = clear ? 0 : readAmount(text);
    if (!clear && n === null) return;
    setBusy(true);
    try {
      await api.updateReminder(r.id, { amount: n || 0 });
      onSaved && onSaved();
      onClose();
    } catch (e) {
      setBusy(false);
      const { Alert } = require('react-native');
      Alert.alert('Could not save', e.message);
    }
  };
  return (
    <Sheet visible onClose={onClose} title="Amount to pay">
      <View style={{ paddingHorizontal: 20 }}>
        <Text style={s.amtFor} numberOfLines={2}>{r.title}</Text>
        <View style={s.amtRow}>
          <Text style={s.amtRupee}>₹</Text>
          <TextInput style={s.amtInput} value={text} onChangeText={(t) => setText(t.replace(/[^\d.]/g, '').slice(0, 10))}
            placeholder="0" placeholderTextColor={colors.faint} keyboardType="decimal-pad" autoFocus accessibilityLabel="Amount in rupees" />
        </View>
        <Text style={s.amtHint}>The reminder card and the alert will say how much to pay.</Text>
        <Button title={busy ? 'Saving...' : 'Save amount'} onPress={() => save(false)} disabled={busy || readAmount(text) === null} />
        {payAmount(r) ? <Button kind="ghost" title="Remove the amount" onPress={() => save(true)} disabled={busy} /> : null}
      </View>
    </Sheet>
  );
}

/** Large coloured card for the next few bills and events (scrolls sideways on Home). */
export function BigCard({ r, tone, onPress }) {
  const meta = categoryMeta[r.category] || categoryMeta.other;
  const amount = payAmount(r) ? rupeesExact(payAmount(r)) : null;
  return (
    <TouchableOpacity activeOpacity={0.9} onPress={onPress} style={[s.big, { backgroundColor: tone.bg, overflow: 'hidden' }]} accessibilityRole="button">
      {tone.bg2 && tone.bg2 !== tone.bg ? <LinearGradient colors={[tone.bg, tone.bg2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} /> : null}
      <View style={s.bigTop}>
        <View style={[s.bigIcon, { backgroundColor: tone.soft }]}>
          <Ionicons name={meta.icon} size={20} color="#FFFFFF" />
        </View>
        <Text style={s.bigTitle} numberOfLines={2}>{r.title}</Text>
      </View>
      <Text style={s.bigWhen}>{fmtDate(r.due_at)}</Text>
      {amount ? <Text style={s.bigAmount}>{amount} <Text style={s.bigAmountLabel}>to pay</Text></Text> : null}
      <Text style={s.bigRel}>{relativeDay(r.due_at)}</Text>
      {r.place ? <Text style={s.bigWhen} numberOfLines={1}>{r.place.name}</Text> : null}
    </TouchableOpacity>
  );
}

/** Half-width white card (two per row) for tasks. */
export function MiniCard({ r, onPress, onDone }) {
  const [confirming, setConfirming] = useState(false);
  const meta = categoryMeta[r.category] || categoryMeta.other;
  const urg = urgencyOf(r);
  return (
    <TouchableOpacity activeOpacity={0.9} onPress={onPress} style={s.mini} accessibilityRole="button">
      <View style={s.miniTop}>
        <View style={s.miniIcon}><Ionicons name={meta.icon} size={18} color={colors.pinkDeep} /></View>
        <Text style={s.miniTitle} numberOfLines={2}>{r.title}</Text>
      </View>
      {payAmount(r) ? <Text style={s.miniAmount}>{rupeesExact(payAmount(r))} <Text style={s.miniAmountLabel}>to pay</Text></Text> : null}
      <View style={{ flex: 1 }} />
      <View style={s.miniBottom}>
        <Text style={[s.miniMeta, urg === 'overdue' && { color: colors.red }]}>
          {r.label_type ? r.label_type.replace('_', '-').replace(/^./, (c) => c.toUpperCase()) : r.due_at && hasTime(r.due_at) ? fmtTime(r.due_at) : ''}
        </Text>
        <Text style={[s.miniMeta, urg === 'overdue' && { color: colors.red }]}>{relativeDay(r.due_at)}</Text>
      </View>
      {onDone ? (
        <TouchableOpacity onPress={() => setConfirming(true)} style={s.miniDone} accessibilityRole="button" accessibilityLabel={`Mark ${r.title} as done`}>
          <Ionicons name="checkmark" size={16} color={colors.ok} />
          <Text style={s.miniDoneText}>Done</Text>
        </TouchableOpacity>
      ) : null}
      {confirming ? <ConfirmDone r={r} onDone={onDone} onClose={() => setConfirming(false)} /> : null}
    </TouchableOpacity>
  );
}

export function ProductCard({ product, name }) {
  return (
    <View style={s.product}>
      {product && product.image_url ? (
        <Image source={{ uri: product.image_url }} style={s.productImg} resizeMode="contain" />
      ) : (
        <View style={[s.productImg, { alignItems: 'center', justifyContent: 'center' }]}>
          <Ionicons name="barcode-outline" size={28} color={colors.pinkDeep} />
        </View>
      )}
      <View style={{ flex: 1, marginLeft: 14 }}>
        <Text style={s.productName} numberOfLines={2}>{name || (product && product.name) || 'Unknown product'}</Text>
        {product && (product.brand || product.quantity) ? (
          <Text style={s.menuHint}>{[product.brand, product.quantity].filter(Boolean).join(', ')}</Text>
        ) : null}
        {product ? <Text style={s.menuHint}>Barcode {product.barcode}</Text> : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------- avatar, sheet
/** Profile photo, or the first letter of the name on a coloured circle. */
export function Avatar({ name, photo, size = 46, color = colors.lavender, style }) {
  const letter = (name || '?').trim().slice(0, 1).toUpperCase();
  return photo ? (
    <Image source={{ uri: photo }} style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.tint }, style]} />
  ) : (
    <View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Text style={{ fontFamily: fonts.serif, color: '#FFFFFF', fontWeight: '700', fontSize: size * 0.42 }}>{letter}</Text>
    </View>
  );
}

/** A panel that slides up from the bottom (calendar, day planner). */
/**
 * Height of the on-screen keyboard while it is open, else 0.
 * Pop-ups (Modal) are not pushed up by the keyboard on Android, so they add this as space at the bottom.
 */
export function useKeyboardSpace() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight((e && e.endCoordinates && e.endCoordinates.height) || 0));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return height;
}

/**
 * A panel that slides up from the bottom.
 * expandable: drag the handle up (or tap the expand button) to fill the screen, drag it down to
 * shrink it again; dragging down when it is small closes it. Used by Notifications.
 */
export function Sheet({ visible, onClose, title, children, expandable = false }) {
  const keyboard = useKeyboardSpace();
  const scroller = useRef(null);
  const [full, setFull] = useState(false);
  const fullRef = useRef(false);
  const setSize = (v) => {
    LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
    fullRef.current = v;
    setFull(v);
  };
  useEffect(() => { if (!visible) { fullRef.current = false; setFull(false); } }, [visible]);
  const drag = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderRelease: (_, g) => {
      if (g.dy < -40 && !fullRef.current) setSize(true);
      else if (g.dy > 60) { if (fullRef.current) setSize(false); else onCloseRef.current && onCloseRef.current(); }
    },
  })).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // When the keyboard opens, the sheet sits on top of it and scrolls so the text box and its button show.
  useEffect(() => {
    if (keyboard && scroller.current) setTimeout(() => scroller.current && scroller.current.scrollToEnd({ animated: true }), 60);
  }, [keyboard]);
  const top = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 44;
  const grab = expandable ? drag.panHandlers : {};
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={full ? () => setSize(false) : onClose} statusBarTranslucent>
      <View style={[s.sheetWrap, { paddingBottom: keyboard }]}>
        {full ? null : <TouchableOpacity style={{ flex: 1, minHeight: 40 }} activeOpacity={1} onPress={onClose} accessibilityLabel="Close" />}
        <View style={[s.sheet, keyboard ? { maxHeight: '100%' } : null, full && s.sheetFull, full && { paddingTop: top + 8 }]}>
          <View {...grab}>
            <TouchableOpacity activeOpacity={1} onPress={expandable ? () => setSize(!full) : undefined} disabled={!expandable}
              accessibilityRole={expandable ? 'button' : undefined} accessibilityLabel={expandable ? (full ? 'Make smaller' : 'Expand to full screen') : undefined}
              style={{ paddingVertical: 4 }}>
              <View style={s.sheetHandle} />
            </TouchableOpacity>
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle}>{title}</Text>
              {expandable ? (
                <IconButton icon={full ? 'contract' : 'expand'} size={40} label={full ? 'Make smaller' : 'Expand to full screen'} onPress={() => setSize(!full)} />
              ) : null}
              <View style={{ width: expandable ? 8 : 0 }} />
              <IconButton icon="close" size={40} label="Close" onPress={onClose} />
            </View>
          </View>
          <ScrollView ref={scroller} style={full ? { flex: 1 } : null} contentContainerStyle={{ paddingBottom: keyboard ? 16 : 32 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** The Remino logo: a white R with a clock in its bowl and a yellow spark, on a purple tile.
 *  The tile is part of the picture, so it reads on light and dark themes. */
export function Logo({ size = 40, style }) {
  return (
    <View style={[{ width: size, height: size, borderRadius: size * 0.225, overflow: 'hidden' }, style]}
      accessibilityRole="image" accessibilityLabel="Remino AI">
      <Image source={require('../assets/logo-small.png')} style={{ width: size, height: size }} resizeMode="contain" />
    </View>
  );
}

/**
 * A clear menu that slides up from the bottom, in place of the phone's small 3-button box.
 * actions: [{ icon, label, hint, danger, onPress }]. Each choice is a large row with an icon.
 */
export function ActionSheet({ visible, title, subtitle, actions = [], onClose }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.sheetWrap}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { paddingBottom: 28 }]}>
          <View style={s.sheetHandle} />
          <Text style={s.actTitle} numberOfLines={2}>{title}</Text>
          {subtitle ? <Text style={s.actSub}>{subtitle}</Text> : null}
          {actions.filter(Boolean).map((a) => (
            <TouchableOpacity key={a.label} activeOpacity={0.85} style={[s.actRow, a.danger && { backgroundColor: colors.redSoft }]}
              onPress={() => { onClose(); setTimeout(a.onPress, 250); }} accessibilityRole="button" accessibilityLabel={a.label}>
              <View style={[s.actIcon, { backgroundColor: a.danger ? colors.red : colors.pink }]}>
                <Ionicons name={a.icon} size={20} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.actLabel, a.danger && { color: colors.red }]}>{a.label}</Text>
                {a.hint ? <Text style={s.actHint}>{a.hint}</Text> : null}
              </View>
              <Ionicons name="chevron-forward" size={18} color={a.danger ? colors.red : colors.faint} />
            </TouchableOpacity>
          ))}
          <TouchableOpacity onPress={onClose} style={s.actCancel} accessibilityRole="button" accessibilityLabel="Cancel">
            <Text style={s.actCancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ------------------------------------------------------------ month grid
const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Month calendar. `marked` is a Set of 'YYYY-MM-DD' days that have something on them.
 * mark="circle": the day gets a yellow circle (Timeline). mark="dot": a small dot (Family).
 */
export function MonthCalendar({ marked, selected, onSelect, mark = 'circle', initial, plain }) {
  const [month, setMonth] = useState(() => { const d = initial || new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const first = (month.getDay() + 6) % 7; // Monday first
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  // Whole weeks as separate rows: with wrapping, Android's pixel rounding could fit only 6 days
  // in a row and shift every date under the wrong weekday.
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const today = dayKey(new Date());
  const shift = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  return (
    <View style={plain ? s.calPlain : s.calBox}>
      <View style={s.calHead}>
        <Text style={s.calMonth}>{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</Text>
        <TouchableOpacity onPress={() => shift(-1)} style={s.calNav} accessibilityLabel="Previous month"><Ionicons name="chevron-back" size={18} color={colors.ink} /></TouchableOpacity>
        <TouchableOpacity onPress={() => shift(1)} style={s.calNav} accessibilityLabel="Next month"><Ionicons name="chevron-forward" size={18} color={colors.ink} /></TouchableOpacity>
      </View>
      <View style={s.calRow}>
        {WEEK.map((w, i) => <Text key={`w${i}`} style={s.calWd}>{w}</Text>)}
      </View>
      {weeks.map((week, wi) => (
      <View key={`wk${wi}`} style={s.calRow}>
        {week.map((n, i) => {
          if (!n) return <View key={`e${wi}-${i}`} style={s.calCell} />;
          const key = dayKey(new Date(month.getFullYear(), month.getMonth(), n));
          const on = key === selected;
          const isToday = key === today;
          const has = marked.has(key);
          const circle = mark === 'circle' && has;
          return (
            <TouchableOpacity key={key} onPress={() => onSelect(key)} style={s.calCell} accessibilityLabel={`${key}${has ? ', has reminders' : ''}`}>
              <View style={[s.calDay, circle && s.calMarked, isToday && s.calToday, on && s.calOn]}>
                <Text style={[s.calDayText, circle && { color: colors.onMark, fontWeight: '800' }, (isToday || on) && { color: on ? '#FFFFFF' : colors.onInverse }]}>{n}</Text>
              </View>
              {mark === 'dot' && has ? <View style={[s.calDot, on && { backgroundColor: colors.ink }]} /> : <View style={s.calDotSpace} />}
            </TouchableOpacity>
          );
        })}
      </View>
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ styles
/**
 * "Remind me with alarm": shown wherever a reminder with a date or time is added.
 * On: the alert rings at alarm volume (even on silent and Do Not Disturb) and again every
 * minute until you tap Stop or Snooze.
 */
export function AlarmToggle({ value, onChange, style }) {
  return (
    <TouchableOpacity activeOpacity={0.85} onPress={() => onChange(!value)} style={[alarmSt.box, value && alarmSt.on, style]}
      accessibilityRole="switch" accessibilityState={{ checked: !!value }} accessibilityLabel="Remind me with alarm">
      <View style={[alarmSt.icon, value && { backgroundColor: colors.pink }]}>
        <Ionicons name="alarm" size={20} color={value ? '#FFFFFF' : colors.pinkDeep} />
      </View>
      <View style={{ flex: 1, marginRight: 8 }}>
        <Text style={alarmSt.title}>Remind me with alarm</Text>
        <Text style={alarmSt.sub}>{value ? 'Rings loudly, every minute until you tap Stop' : 'Off: a normal reminder alert'}</Text>
      </View>
      <Switch value={!!value} onValueChange={onChange} trackColor={{ false: colors.lineStrong, true: colors.pink }} thumbColor="#FFFFFF" />
    </TouchableOpacity>
  );
}

const alarmSt = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 12, borderWidth: 1.5, borderColor: colors.line },
  on: { borderColor: colors.pink, backgroundColor: colors.pinkSoft },
  icon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  title: { fontSize: 15.5, fontWeight: '800', color: colors.ink },
  sub: { fontSize: 12.5, color: colors.muted, marginTop: 2 },
});

export const s = StyleSheet.create({
  actTitle: { fontSize: 20, fontWeight: '800', color: colors.ink, marginTop: 6, marginBottom: 4 },
  actSub: { fontSize: 14, color: colors.muted, marginBottom: 6 },
  actRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 18, padding: 14, marginTop: 10 },
  actIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  actLabel: { fontSize: 16.5, fontWeight: '800', color: colors.ink },
  actHint: { fontSize: 13, color: colors.muted, marginTop: 2 },
  actCancel: { alignItems: 'center', paddingVertical: 14, marginTop: 8 },
  actCancelText: { fontSize: 16, fontWeight: '700', color: colors.inkSoft },
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: BOTTOM_SPACE },
  header: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12 },
  h1: { fontFamily: fonts.serif, fontSize: fonts.serif ? 32 : 34, fontWeight: fonts.serif ? '700' : '800', color: colors.ink, letterSpacing: fonts.serif ? -0.4 : -1 },
  subtitle: { fontSize: 15, color: colors.muted, marginTop: 6, lineHeight: 21 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 19 },

  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  topTitle: { flex: 1, textAlign: 'center', fontFamily: fonts.serif, fontSize: fonts.serif ? 20 : 18, fontWeight: fonts.serif ? '700' : '800', color: colors.ink, marginHorizontal: 8 },
  iconBtn: { backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.edge, alignItems: 'center', justifyContent: 'center' },

  sectionRow: { flexDirection: 'row', alignItems: 'center', marginTop: 28, marginBottom: 12, minHeight: 26 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: colors.ink },
  sectionCount: { fontSize: 15, fontWeight: '600', color: colors.muted, marginLeft: 8 },
  sectionAction: { fontSize: 14, fontWeight: '600', color: colors.pinkDeep },

  panel: { backgroundColor: colors.surface, borderRadius: radius.panel, overflow: 'hidden' },
  divider: { height: 1, backgroundColor: colors.line, marginLeft: 84 },
  cardBox: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 18, marginBottom: 12 },

  banner: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: 16, padding: 12, marginBottom: 10 },
  bannerWarn: { backgroundColor: colors.amberSoft },
  bannerInfo: { backgroundColor: colors.lavenderSoft },
  bannerText: { flex: 1, marginLeft: 10, color: colors.ink, fontSize: 14, lineHeight: 20 },

  empty: { alignItems: 'center', paddingVertical: 34, paddingHorizontal: 28 },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyTitle: { fontFamily: fonts.serif, fontSize: 18, fontWeight: '700', color: colors.ink, marginBottom: 4, textAlign: 'center' },
  emptyText: { fontSize: 15, color: colors.muted, textAlign: 'center', lineHeight: 21 },

  menuRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16 },
  menuIcon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  menuTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  menuHint: { fontSize: 13, color: colors.muted, marginTop: 2, lineHeight: 18 },

  btn: { minHeight: 52, borderRadius: radius.button, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22, marginVertical: 4 },
  btnSmall: { minHeight: 40, paddingHorizontal: 16 },
  btnText: { fontSize: 16, fontWeight: '700' },

  pill: { flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: colors.pinkSoft, marginRight: 8, marginBottom: 8 },
  pillSmall: { minHeight: 36, paddingHorizontal: 14 },
  pillActive: { backgroundColor: colors.pink },
  pillText: { fontSize: 14, fontWeight: '600', color: colors.pinkDeep },
  pillTextActive: { color: '#FFFFFF' },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 2 },
  segment: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 999, padding: 4 },
  segItem: { flex: 1, minHeight: 38, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  segOn: { backgroundColor: colors.inverse },
  segText: { fontSize: 14, fontWeight: '700', color: colors.inkSoft },
  segTextOn: { color: colors.onInverse },

  chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 8, paddingVertical: 2 },
  chipText: { fontSize: 12, fontWeight: '600' },

  fieldLabel: { fontSize: 13, fontWeight: '600', color: colors.inkSoft, marginBottom: 6 },
  input: { backgroundColor: colors.tintQuiet, borderWidth: 1.5, borderColor: colors.tintQuiet, borderRadius: radius.field, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.ink },
  inputFocus: { borderColor: colors.pink, backgroundColor: colors.surface },

  tile: { width: 54, height: 58, borderRadius: radius.tile, alignItems: 'center', justifyContent: 'center' },
  tileMonth: { fontSize: 12, fontWeight: '700', lineHeight: 14 },
  tileDay: { fontFamily: fonts.serif, fontSize: 23, fontWeight: '700', lineHeight: 28, fontVariant: ['tabular-nums'] },

  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 14 },
  rowBody: { flex: 1, marginLeft: 16 },
  rowTitle: { fontSize: 16, fontWeight: '700', color: colors.ink, lineHeight: 21 },
  struck: { textDecorationLine: 'line-through', color: colors.muted },
  rowWhen: { fontSize: 14, color: colors.inkSoft, marginTop: 2 },
  rowRel: { fontSize: 14, fontWeight: '600', marginTop: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 6 },
  metaText: { fontSize: 13, color: colors.muted, marginLeft: 4, marginRight: 12 },
  metaShared: { flexDirection: 'row', alignItems: 'center' },
  lastComment: { fontSize: 12.5, color: colors.muted, fontStyle: 'italic', marginTop: 4 },
  tipRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 8, backgroundColor: colors.pinkSoft, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 6, alignSelf: 'flex-start' },
  tipText: { flexShrink: 1, fontSize: 13, color: colors.pinkDeep, marginLeft: 6, lineHeight: 18, fontWeight: '600' },
  panelLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 14 },
  panelLinkText: { fontSize: 14, fontWeight: '700', color: colors.pinkDeep, marginRight: 4 },
  delBtn: { width: 36, height: 42, alignItems: 'center', justifyContent: 'center', marginLeft: 4 },
  checkBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.okSoft, alignItems: 'center', justifyContent: 'center', marginLeft: 10 },

  big: { width: 250, minHeight: 168, borderRadius: 26, padding: 18, marginRight: 12 },
  bigTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  bigIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginRight: 10, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.7)' },
  bigTitle: { flex: 1, fontFamily: fonts.serif, fontSize: 19, fontWeight: '700', color: '#FFFFFF', lineHeight: 24 },
  bigWhen: { fontSize: 15, color: 'rgba(255,255,255,0.92)', marginTop: 2 },
  bigAmount: { fontFamily: fonts.serif, fontSize: 26, fontWeight: '800', color: '#FFFFFF', marginTop: 8 },
  bigAmountLabel: { fontSize: 14, fontWeight: '700', color: 'rgba(255,255,255,0.85)' },
  miniAmount: { fontFamily: fonts.serif, fontSize: 18, fontWeight: '800', color: colors.pinkDeep, marginTop: 8 },
  miniAmountLabel: { fontSize: 12, fontWeight: '700', color: colors.muted },
  payPill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', borderRadius: 999, paddingVertical: 5, paddingHorizontal: 11, marginTop: 6 },
  payPillEmpty: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.lineStrong, paddingVertical: 4 },
  payPillText: { fontSize: 15, fontWeight: '800', marginLeft: 6 },
  payPillAdd: { fontSize: 13, fontWeight: '700', marginLeft: 5 },
  amtFor: { fontSize: 15, color: colors.muted, marginBottom: 8 },
  amtRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.tintQuiet, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 6 },
  amtRupee: { fontFamily: fonts.serif, fontSize: 38, fontWeight: '800', color: colors.ink, marginRight: 6 },
  amtInput: { flex: 1, fontFamily: fonts.serif, fontSize: 38, fontWeight: '800', color: colors.ink },
  amtHint: { fontSize: 13.5, color: colors.muted, marginTop: 10, marginBottom: 14, lineHeight: 19 },
  bigRel: { fontSize: 16, fontWeight: '700', color: '#FFFFFF', marginTop: 10 },

  mini: { width: '48.5%', minHeight: 150, backgroundColor: colors.surface, borderRadius: 22, padding: 14, marginBottom: 12 },
  miniTop: { flexDirection: 'row', alignItems: 'flex-start' },
  miniIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  miniTitle: { flex: 1, fontFamily: fonts.serif, fontSize: 15, fontWeight: '700', color: colors.ink, lineHeight: 20 },
  miniBottom: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  miniMeta: { fontSize: 13, color: colors.muted },
  miniDone: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.okSoft, borderRadius: 999, paddingVertical: 7, marginTop: 10 },
  miniDoneText: { fontSize: 13, fontWeight: '700', color: colors.ok, marginLeft: 4 },

  product: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 22, padding: 14, marginBottom: 14 },
  productImg: { width: 64, height: 64, borderRadius: 16, backgroundColor: colors.pinkSoft },
  productName: { fontFamily: fonts.serif, fontSize: 18, fontWeight: '700', color: colors.ink },
  sheetWrap: { flex: 1, backgroundColor: 'rgba(12,8,14,0.45)' },
  sheet: { backgroundColor: colors.paper, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 18, paddingTop: 8, maxHeight: '88%' },
  sheetFull: { flex: 1, maxHeight: '100%', borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  sheetHandle: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: colors.lineStrong, marginBottom: 8 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  sheetTitle: { flex: 1, fontFamily: fonts.serif, fontSize: 22, fontWeight: fonts.serif ? '700' : '800', color: colors.ink },

  calPlain: { paddingHorizontal: 2 },
  hints: { marginTop: 10 },
  hint: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.pinkSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, marginTop: 6 },
  hintText: { flex: 1, marginHorizontal: 8, fontSize: 14, fontWeight: '700', color: colors.pinkDeep },
  dtRow: { flexDirection: 'row', alignItems: 'flex-end' },
  dtBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 13, borderWidth: 1.5, borderColor: colors.line },
  dtBoxOn: { backgroundColor: colors.pinkSoft, borderColor: colors.pink },
  dtText: { marginLeft: 8, fontSize: 15, fontWeight: '700', color: colors.ink, flexShrink: 1 },
  pickCancel: { paddingHorizontal: 10, paddingVertical: 8 },
  pickCancelText: { fontSize: 15, fontWeight: '700', color: colors.pinkDeep },
  pickSave: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.pink, borderWidth: 1.5, borderColor: colors.pink, marginLeft: 4 },
  pickSaveIdle: { backgroundColor: 'transparent', borderColor: colors.lineStrong },
  pickSaveText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  pickArea: { marginTop: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.lineStrong, borderRadius: 20, padding: 10, backgroundColor: colors.surface },
  wheelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: WHEEL_ITEM * WHEEL_ROWS },
  wheelBand: { position: 'absolute', left: 8, right: 8, top: WHEEL_ITEM * 2, height: WHEEL_ITEM, borderRadius: 12, backgroundColor: colors.tint },
  wheelItem: { height: WHEEL_ITEM, alignItems: 'center', justifyContent: 'center' },
  wheelText: { fontSize: 22, fontWeight: '600', color: colors.ink },
  wheelOn: { fontSize: 26, fontWeight: '800', color: colors.ink },
  wheelColon: { fontSize: 24, fontWeight: '800', color: colors.ink, marginHorizontal: 6 },
  calBox: { backgroundColor: colors.glass, borderRadius: 28, padding: 14, borderWidth: 1, borderColor: colors.edge },
  calHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, paddingHorizontal: 4 },
  calMonth: { flex: 1, fontFamily: fonts.serif, fontSize: 18, fontWeight: '700', color: colors.ink },
  calNav: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  calRow: { flexDirection: 'row' },
  calWd: { flex: 1, textAlign: 'center', fontSize: 13, fontWeight: '700', color: colors.muted, marginBottom: 8 },
  calCell: { flex: 1, alignItems: 'center', marginBottom: 4 },
  calDay: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  calMarked: { backgroundColor: colors.mark },
  calToday: { backgroundColor: colors.inverse },
  calOn: { backgroundColor: colors.pink },
  calDayText: { fontSize: 15, fontWeight: '600', color: colors.ink },
  calDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.pink, marginTop: 3 },
  calDotSpace: { height: 9 },
});
