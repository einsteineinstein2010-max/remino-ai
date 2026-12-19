import { Platform } from 'react-native';

// Remino design tokens. Three colour themes (Default, Ocean, Sunset), each with a light
// and a dark version. The choice is read once when the app starts (see App.js and
// src/prefs.js); changing it in Profile saves it and restarts the app.
//
// Token names stay the same in every theme: `pink` is "the accent colour" (pink, teal or
// orange), `lavender` is the second colour. Overdue keeps its own red in every theme.

const prefs = (typeof global !== 'undefined' && global.__REMINO_PREFS) || { theme: 'default', dark: false };

const THEMES = {
  // Remino (v0.20, from the Google Stitch design): soft lavender-white background, white cards,
  // Remino purple, a yellow day card, bright pastel tiles, a dark tab bar with a purple Create button.
  default: {
    label: 'Remino', sans: true, navyBar: true, bento: true,
    swatch: ['#5B4BDB', '#FCE38A', '#B8F05E', '#FF9A5C', '#8DD6F5'],
    preview: { bg: '#F4F3FB', hero: '#FCE38A', tiles: ['#B8F05E', '#FF9A5C', '#8DD6F5', '#C9A8FF'] },
    hero: { colors: ['#FCE38A', '#FDEBA8'], fg: '#1A1B21', fgSoft: 'rgba(26,27,33,0.74)', line: 'rgba(26,27,33,0.12)' },
    tiles: [
      { bg: '#B8F05E', fg: '#1A1B21' }, { bg: '#FF9A5C', fg: '#1A1B21' },
      { bg: '#8DD6F5', fg: '#1A1B21' }, { bg: '#C9A8FF', fg: '#1A1B21' },
    ],
    bar: { tint: 'rgba(26,27,33,0.96)', bubble: '#5B4BDB', bubbleIcon: '#FFFFFF', icon: 'rgba(241,240,248,0.72)', label: 'rgba(241,240,248,0.68)', on: '#FFFFFF' },
    light: {
      blush: '#F4F3FB', lilac: '#EEEDF5', paper: '#F7F6FD', surface: '#FFFFFF',
      pink: '#5B4BDB', pinkDeep: '#422EC2', pinkSoft: '#E4DFFF', lavender: '#8D83FF', lavenderSoft: '#EEEBFF',
      tint: '#EEEDF5', tintQuiet: '#F4F3FB', line: '#E8E7EF', lineStrong: '#C8C4D7',
      cards: ['#5B4BDB', '#6D5CF0', '#4B3CC8', '#7C6CF2'], cards2: ['#7B6BFF', '#8D83FF', '#6D5CF5', '#9A8BFF'],
      ink: '#1A1B21', inkSoft: '#474554', muted: '#6B6880', faint: '#A9A6BA', inverse: '#1A1B21', onInverse: '#FFFFFF',
    },
    dark: {
      blush: '#1C1B26', lilac: '#22212E', paper: '#17161F', surface: '#24232F',
      pink: '#7C6CF2', pinkDeep: '#C6C0FF', pinkSoft: '#332E66', lavender: '#8D83FF', lavenderSoft: '#2C2858',
      tint: '#2C2B39', tintQuiet: '#211F2B', line: '#33323F', lineStrong: '#474554',
      cards: ['#5B4BDB', '#6D5CF0', '#4B3CC8', '#7C6CF2'], cards2: ['#7B6BFF', '#8D83FF', '#6D5CF5', '#9A8BFF'],
      ink: '#F1F0F8', inkSoft: '#D3D1E2', muted: '#A3A0B8', faint: '#706D86', inverse: '#F1F0F8', onInverse: '#17161F',
    },
  },
  // Indigo: periwinkle background, white cards, violet gradients, a dark navy tab bar.
  indigo: {
    label: 'Indigo', swatch: ['#5B3FF0', '#8B73FF', '#1C1A4A'], sans: true, navyBar: true,
    light: {
      blush: '#E6ECFA', lilac: '#D5DFF5', paper: '#DFE7F7', surface: '#FFFFFF',
      pink: '#5B3FF0', pinkDeep: '#4529D8', pinkSoft: '#E8E4FF', lavender: '#8B73FF', lavenderSoft: '#EEEBFF',
      tint: '#ECEFFA', tintQuiet: '#F4F6FC', line: '#E4E8F4', lineStrong: '#CCD3E8',
      cards: ['#5B3FF0', '#6D4BFA', '#4B32D4', '#7C5CFF'], cards2: ['#7B6BFF', '#9A7BFF', '#6D5CF5', '#A48BFF'],
      ink: '#14122B', inkSoft: '#3F3D5C', muted: '#6D6B88', faint: '#A9A8C2', inverse: '#1C1A4A', onInverse: '#FFFFFF',
    },
    dark: {
      blush: '#1B1846', lilac: '#141238', paper: '#17153F', surface: '#24215A',
      pink: '#6E55FF', pinkDeep: '#B9ACFF', pinkSoft: '#2F2A73', lavender: '#9C87FF', lavenderSoft: '#2C2868',
      tint: '#2B2766', tintQuiet: '#221F55', line: '#302C6B', lineStrong: '#433E85',
      cards: ['#5B3FF0', '#6D4BFA', '#4B32D4', '#7C5CFF'], cards2: ['#7B6BFF', '#9A7BFF', '#6D5CF5', '#A48BFF'],
      ink: '#F3F2FF', inkSoft: '#D2CFF2', muted: '#A19DCB', faint: '#716DA3', inverse: '#F3F2FF', onInverse: '#17153F',
    },
  },
  blossom: {
    label: 'Blossom', swatch: ['#8A4FD6', '#CC3088', '#F5B700'],
    light: {
      blush: '#FCEEF5', lilac: '#EDE4F8', paper: '#FBF3F8',
      pink: '#CC3088', pinkDeep: '#B9257A', pinkSoft: '#FCE1F0', lavender: '#8A4FD6', lavenderSoft: '#EFE5FB',
      tint: '#F6E8F1', tintQuiet: '#F7F1F6', line: '#F1E3EC', lineStrong: '#E3CFDD',
      cards: ['#CC3088', '#8A4FD6', '#C23C5E', '#6F4FCF'],
    },
    dark: {
      blush: '#1C1421', lilac: '#241A2F', paper: '#1C1421', surface: '#2B2132',
      pink: '#CC3088', pinkDeep: '#F59AD0', pinkSoft: '#47203B', lavender: '#9D6BE6', lavenderSoft: '#30244A',
      tint: '#36283E', tintQuiet: '#2E2335', line: '#3A2E43', lineStrong: '#4B3D56',
      cards: ['#B02A76', '#7744C2', '#A8344F', '#5E42B8'],
    },
  },
  ocean: {
    label: 'Ocean', swatch: ['#0E7490', '#06B6D4', '#2563EB'],
    light: {
      blush: '#E9F6F9', lilac: '#E2ECFB', paper: '#EEF6F9',
      pink: '#0E7490', pinkDeep: '#0B5F75', pinkSoft: '#D3EFF4', lavender: '#2563EB', lavenderSoft: '#E0EAFD',
      tint: '#E2F0F4', tintQuiet: '#EEF5F8', line: '#DCEBF0', lineStrong: '#C5DCE5',
      cards: ['#0E7490', '#2563EB', '#0F766E', '#4338CA'],
    },
    dark: {
      blush: '#0D1A20', lilac: '#101B2C', paper: '#0D1A20', surface: '#16262E',
      pink: '#0E7490', pinkDeep: '#67D3E8', pinkSoft: '#123A45', lavender: '#5B8DEF', lavenderSoft: '#1A2A48',
      tint: '#1C3139', tintQuiet: '#172A32', line: '#22363F', lineStrong: '#2E4651',
      cards: ['#0E6A83', '#1F55C9', '#0E6A62', '#3B37B0'],
    },
  },
  sunset: {
    label: 'Sunset', swatch: ['#EA580C', '#E11D48', '#F59E0B'],
    light: {
      blush: '#FFF3E7', lilac: '#FDE6E2', paper: '#FFF4EC',
      pink: '#C2410C', pinkDeep: '#9A3412', pinkSoft: '#FFE3D3', lavender: '#BE123C', lavenderSoft: '#FFE1E7',
      tint: '#FBEADF', tintQuiet: '#FDF3EC', line: '#F6E3D6', lineStrong: '#EBCDB9',
      cards: ['#C2410C', '#BE123C', '#B45309', '#9F1239'],
    },
    dark: {
      blush: '#1E1410', lilac: '#241414', paper: '#1E1410', surface: '#2E201A',
      pink: '#C2410C', pinkDeep: '#FDBA8C', pinkSoft: '#4A2416', lavender: '#F0567A', lavenderSoft: '#4A1A26',
      tint: '#3A2A22', tintQuiet: '#33241D', line: '#43312A', lineStrong: '#574036',
      cards: ['#B03C0B', '#AD1036', '#A14A08', '#8E1036'],
    },
  },
  // ---------------------------------------------------------------- special themes
  // They change the layout a little too (themeFlags.bento): a bright main card with dark text,
  // coloured number tiles on Home and a tile grid in My Life.
  honey: {
    label: 'Honey', special: true, sans: true, navyBar: true, bento: true,
    swatch: ['#FBAB57', '#FEC674', '#222222', '#FFF3E2'],
    preview: { bg: '#FFF3E2', hero: '#FBAB57', tiles: ['#222222', '#FEC674', '#FFFFFF', '#FBAB57'] },
    hero: { colors: ['#FBAB57', '#FEC674'], fg: '#222222', fgSoft: 'rgba(34,34,34,0.72)', line: 'rgba(34,34,34,0.14)' },
    tiles: [
      { bg: '#FBAB57', fg: '#222222' }, { bg: '#222222', fg: '#FFF3E2' },
      { bg: '#FEC674', fg: '#222222' }, { bg: '#FFFFFF', fg: '#222222' },
    ],
    bar: { tint: 'rgba(34,34,34,0.94)', bubble: '#FBAB57', bubbleIcon: '#222222', icon: 'rgba(255,243,226,0.72)', label: 'rgba(255,243,226,0.68)', on: '#FFF3E2' },
    light: {
      blush: '#FFF3E2', lilac: '#FFE9CC', paper: '#FFF6EA', surface: '#FFFFFF',
      pink: '#222222', pinkDeep: '#A65800', pinkSoft: '#FFE6C4', lavender: '#E8902F', lavenderSoft: '#FFF0DA',
      tint: '#FBEBD4', tintQuiet: '#FFF4E6', line: '#F3E1C7', lineStrong: '#E4CAA4',
      cards: ['#FBAB57', '#FEC674', '#F59E45', '#FFC36B'],
      ink: '#222222', inkSoft: '#4A4036', muted: '#76685A', faint: '#B5A58E', inverse: '#222222', onInverse: '#FFF3E2',
    },
    dark: {
      blush: '#1E1E1E', lilac: '#272118', paper: '#1C1C1C', surface: '#2A2A2A',
      pink: '#C66A0A', pinkDeep: '#FEC674', pinkSoft: '#3D2C17', lavender: '#FBAB57', lavenderSoft: '#3A2B18',
      tint: '#333333', tintQuiet: '#2B2B2B', line: '#383838', lineStrong: '#4A4A4A',
      cards: ['#FBAB57', '#FEC674', '#F59E45', '#FFC36B'],
      ink: '#FFF3E2', inkSoft: '#E6D8C4', muted: '#B3A590', faint: '#7D7262', inverse: '#FFF3E2', onInverse: '#222222',
    },
  },
  candy: {
    label: 'Candy', special: true, sans: true, navyBar: true, bento: true,
    swatch: ['#FCDC6B', '#FF9B5E', '#B8F15F', '#C9A7FF', '#8FD7F7'],
    preview: { bg: '#272937', hero: '#FCDC6B', tiles: ['#FF9B5E', '#B8F15F', '#C9A7FF', '#8FD7F7'] },
    hero: { colors: ['#FCDC6B', '#FDE68F'], fg: '#1E1F29', fgSoft: 'rgba(30,31,41,0.72)', line: 'rgba(30,31,41,0.14)' },
    tiles: [
      { bg: '#FF9B5E', fg: '#1E1F29' }, { bg: '#B8F15F', fg: '#1E1F29' },
      { bg: '#C9A7FF', fg: '#1E1F29' }, { bg: '#8FD7F7', fg: '#1E1F29' }, { bg: '#FCDC6B', fg: '#1E1F29' },
    ],
    bar: { tint: 'rgba(30,31,42,0.94)', bubble: '#C9A7FF', bubbleIcon: '#1E1F29', icon: 'rgba(244,244,250,0.72)', label: 'rgba(244,244,250,0.66)', on: '#F4F4FA' },
    light: {
      blush: '#F2F3F8', lilac: '#E4E6F2', paper: '#ECEEF5', surface: '#FFFFFF',
      pink: '#6B4EE6', pinkDeep: '#5236C4', pinkSoft: '#ECE6FF', lavender: '#2F8FC2', lavenderSoft: '#E1F2FB',
      tint: '#E7E9F3', tintQuiet: '#F1F2F8', line: '#E0E2EE', lineStrong: '#C9CCDD',
      cards: ['#FCDC6B', '#FF9B5E', '#B8F15F', '#C9A7FF'],
      ink: '#1E1F29', inkSoft: '#43465A', muted: '#6C6F86', faint: '#A6A9BE', inverse: '#1E1F29', onInverse: '#FFFFFF',
    },
    dark: {
      blush: '#2D2F3E', lilac: '#34354B', paper: '#272937', surface: '#343647',
      pink: '#7C5CFA', pinkDeep: '#C9A7FF', pinkSoft: '#3E3866', lavender: '#8FD7F7', lavenderSoft: '#2C3F52',
      tint: '#3B3D51', tintQuiet: '#303243', line: '#3E4055', lineStrong: '#4E5169',
      cards: ['#FCDC6B', '#FF9B5E', '#B8F15F', '#C9A7FF'],
      ink: '#F4F4FA', inkSoft: '#D3D4E2', muted: '#A2A4BC', faint: '#6F7290', inverse: '#F4F4FA', onInverse: '#272937',
    },
  },
};

const LIGHT_BASE = {
  surface: '#FFFFFF', glass: 'rgba(255,255,255,0.78)', edge: '#FFFFFF',
  ink: '#1C1421', inkSoft: '#4A4051', muted: '#74677B', faint: '#B3A8B8',
  inverse: '#1C1421', onInverse: '#FFFFFF', bar: '#1C1421', barItem: '#2E2533',
  red: '#DF3D4A', redSoft: '#FDE3E6', ok: '#1D8358', okSoft: '#E0F4E9', amber: '#9A5B00', amberSoft: '#FFF0D4',
};
const DARK_BASE = {
  glass: 'rgba(255,255,255,0.07)', edge: 'rgba(255,255,255,0.10)',
  ink: '#F6EEF8', inkSoft: '#D9CEDF', muted: '#ABA0B1', faint: '#7F7387',
  inverse: '#F6EEF8', onInverse: '#1C1421', bar: '#0B080D', barItem: '#2A2230',
  red: '#F26B74', redSoft: '#4A1F26', ok: '#52C48E', okSoft: '#163A2A', amber: '#F0B45A', amberSoft: '#3D2E14',
};

export const THEME_LIST = Object.entries(THEMES).map(([key, t]) => ({ key, label: t.label, swatch: t.swatch, special: !!t.special, preview: t.preview || null }));
const chosen = THEMES[prefs.theme] || THEMES.default;
// bento: special themes (Honey, Candy) show number tiles on Home and a tile grid in My Life.
export const themeFlags = { sans: !!chosen.sans, navyBar: !!chosen.navyBar, bento: !!chosen.bento };
// Tab bar colours for special themes (null: the usual glass).
export const barTheme = chosen.bar || null;
export const isDark = !!prefs.dark;
const pal = { ...(isDark ? { ...LIGHT_BASE, ...DARK_BASE } : LIGHT_BASE), ...(isDark ? chosen.dark : chosen.light) };

export const colors = {
  ...pal,
  // Calendar marks for upcoming days (yellow in every theme).
  mark: '#F5B700',
  onMark: '#1C1421',
  // Older names kept so every screen keeps working.
  marigold: pal.pink,
  marigoldSoft: pal.pinkSoft,
  warn: pal.pinkDeep,
  vermilion: pal.red,
  vermilionSoft: pal.redSoft,
  bg: pal.paper,
  card: pal.surface,
  brand: pal.ink,
  brandSoft: pal.tint,
  bad: pal.red,
};

// v0.25: chat colours follow the theme (they were always pink). My bubbles use the accent
// colour, blended into the second colour only when white text still reads on it.
function lum(hex) {
  const h = (hex || '').replace('#', '');
  if (h.length !== 6) return 1;
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function darken(hex, by) {
  const h = (hex || '#000000').replace('#', '');
  return `#${[0, 2, 4].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * (1 - by)).toString(16).padStart(2, '0')).join('')}`;
}
const whiteOn = (hex) => 1.05 / (lum(hex) + 0.05);   // contrast of white text on this colour
const mineFrom = whiteOn(pal.pink) >= 3 ? pal.pink : darken(pal.pink, 0.3);
const mineTo = whiteOn(pal.lavender) >= 3 && pal.lavender !== pal.pink ? pal.lavender : darken(mineFrom, 0.22);
export const chatTheme = isDark ? {
  bg: pal.paper, head: pal.blush, other: pal.surface, otherLine: pal.lineStrong, input: pal.surface, inputLine: pal.lineStrong,
  ink: pal.ink, soft: pal.inkSoft, muted: pal.muted, line: pal.line, day: pal.tint, quote: 'rgba(255,255,255,0.08)',
  mine: [mineFrom, mineTo], accent: pal.pinkDeep, accentSoft: pal.pinkSoft, red: pal.red, waveOff: 'rgba(255,255,255,0.3)',
} : {
  bg: pal.paper, head: pal.surface, other: pal.surface, otherLine: pal.lineStrong, input: pal.surface, inputLine: pal.line,
  ink: pal.ink, soft: pal.inkSoft, muted: pal.muted, line: pal.line, day: pal.tint, quote: pal.lavenderSoft,
  mine: [mineFrom, mineTo], accent: whiteOn(pal.pink) >= 3 ? pal.pink : pal.pinkDeep, accentSoft: pal.pinkSoft, red: pal.red, waveOff: pal.lineStrong,
};

// Headlines: heavy sans-serif in Indigo (like a banking app), serif in the other themes
// (Noto Serif on Android). No font download needed.
export const fonts = {
  serif: chosen.sans ? undefined : 'serif',
};

export const radius = { tile: 14, field: 16, button: 999, panel: 24, card: 24, pill: 999 };

// One icon and one label per category. Icons are Ionicons names.
export const categoryMeta = {
  task: { label: 'Task', icon: 'checkbox-outline' },
  exam: { label: 'Exam', icon: 'school-outline' },
  assignment: { label: 'Assignment', icon: 'document-text-outline' },
  bill: { label: 'Bill', icon: 'receipt-outline' },
  subscription: { label: 'Subscription', icon: 'repeat-outline' },
  appointment: { label: 'Appointment', icon: 'calendar-outline' },
  food_expiry: { label: 'Food', icon: 'nutrition-outline' },
  warranty: { label: 'Warranty', icon: 'shield-checkmark-outline' },
  renewal: { label: 'Renewal', icon: 'refresh-outline' },
  event: { label: 'Event', icon: 'sparkles-outline' },
  other: { label: 'Other', icon: 'ellipsis-horizontal-circle-outline' },
  grocery: { label: 'Grocery', icon: 'basket-outline' },
  inventory: { label: 'In stock', icon: 'cube-outline' },
  return: { label: 'Return', icon: 'return-down-back-outline' },
  document: { label: 'Document', icon: 'folder-open-outline' },
  vehicle: { label: 'Vehicle', icon: 'car-outline' },
  health: { label: 'Health', icon: 'medkit-outline' },
  habit: { label: 'Habit', icon: 'leaf-outline' },
  travel: { label: 'Travel', icon: 'airplane-outline' },
  memory: { label: 'Note', icon: 'reader-outline' },
};

export const categoryLabel = Object.fromEntries(Object.entries(categoryMeta).map(([k, v]) => [k, v.label]));

// Lists and notes, not reminders: they have no date and stay out of the Timeline.
export const LIST_CATEGORIES = ['grocery', 'inventory', 'memory'];
// Kept off the Timeline: lists/notes, plus daily habits (they repeat, so they are never "overdue").
export const OFF_TIMELINE = [...LIST_CATEGORIES, 'habit'];

// Date-tile colours by urgency.
export const tileTone = {
  overdue: { bg: colors.red, fg: '#FFFFFF' },
  today: { bg: colors.pink, fg: '#FFFFFF' },
  soon: { bg: colors.tint, fg: colors.ink },
  later: { bg: colors.tintQuiet, fg: colors.muted },
  done: { bg: colors.okSoft, fg: colors.ok },
};

export const urgencyColor = {
  overdue: colors.red,
  today: colors.pinkDeep,
  soon: colors.inkSoft,
  later: colors.muted,
};

// Big coloured cards (Home "coming up", Family). Text on them is always white and large.
export const cardTones = pal.cards.map((bg, i) => ({ bg, bg2: (pal.cards2 || pal.cards)[i] || bg, soft: 'rgba(255,255,255,0.22)' }));

// The big card at the top of Home and Create. Special themes use a bright card with dark text.
export const hero = chosen.hero || {
  colors: [cardTones[0].bg, cardTones[0].bg2], fg: '#FFFFFF', fgSoft: 'rgba(255,255,255,0.88)', line: 'rgba(255,255,255,0.22)',
};
// Coloured tiles for the bento layout: [{ bg, fg }], used in turn.
export const bentoTiles = chosen.tiles || pal.cards.map((bg) => ({ bg, fg: '#FFFFFF' }));

// My Life sections, in the order and groups the My Life tab shows them.
// `cats`: categories shown; `add`: what the add form offers ([category, label, needs a date?]);
// `special`: a screen of its own. Asking Remino lives on Home, history on the Timeline.
// My Life section colours (Remino theme): each section keeps its own bright card colour.
export const LIFE_TONES = {
  budget: '#FCE38A', bills: '#B8F05E', subscriptions: '#8DD6F5', food: '#FF9A5C', warranty: '#C9A8FF',
  documents: '#93E5C3', habits: '#FFB8D9', memory: '#FFD9A8', places: '#A9C8FF',
};
export const LIFE_INK = '#1A1B21';
export const usesLifeTones = prefs.theme === 'default' || !THEMES[prefs.theme];

export const LIFE_GROUPS = [['money', 'Money'], ['home', 'Home'], ['personal', 'Personal']];
export const LIFE = [
  { key: 'budget', group: 'money', title: 'Monthly Budget', icon: 'wallet-outline', special: true, blurb: 'Set a limit, track spending, scan bills' },
  { key: 'bills', group: 'money', title: 'Bills', icon: 'receipt-outline', cats: ['bill'], scan: 'bill',
    add: [['bill', 'Bill', true]], blurb: 'Due dates and amounts to pay', monthly: true },
  { key: 'subscriptions', group: 'money', title: 'Subscriptions & Trials', icon: 'card-outline', screen: true, blurb: 'Renewals, free trials, monthly total' },
  { key: 'food', group: 'home', title: 'Food & Grocery', icon: 'nutrition-outline', cats: ['food_expiry', 'grocery'],
    add: [['grocery', 'Shopping item', false], ['food_expiry', 'Food with a date', true]], blurb: 'Expiry dates and your shopping list' },
  { key: 'warranty', group: 'home', title: 'Warranty & Returns', icon: 'shield-checkmark-outline', cats: ['warranty', 'return'], scan: 'warranty',
    add: [['warranty', 'Warranty end', true], ['return', 'Last day to return', true]], blurb: 'Cover that runs out, return windows' },
  // Old Vehicle items (insurance, PUC) show here with the other renewal dates.
  { key: 'documents', group: 'home', title: 'Document Vault', icon: 'folder-open-outline', special: true, cats: ['document', 'renewal', 'vehicle'],
    blurb: 'Aadhaar, licence and other papers' },
  { key: 'habits', group: 'personal', title: 'Habits & Routines', icon: 'flame-outline', special: true, cats: ['habit'],
    blurb: 'Routines, check-ins and your streak' },
  { key: 'memory', group: 'personal', title: 'Notes', icon: 'reader-outline', cats: ['memory'],
    add: [['memory', 'Note', false]], note: 'Details', blurb: 'Where you kept things, and anything to remember' },
  { key: 'places', group: 'personal', title: 'Smart Location', icon: 'location-outline', special: true, blurb: 'Reminders when you reach a place' },
];
