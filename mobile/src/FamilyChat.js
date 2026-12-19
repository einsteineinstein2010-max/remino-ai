// One chat: the family group (everyone in the circle) or a private chat with one member (`peer`).
// Text, photos, voice notes, videos, documents, locations, shared Remino items; reply, react, "Seen", "typing...".
// "@Remino ..." works in the family group. The chat asks the server for changes every few seconds while it is open;
// phones get push alerts when it is closed.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Image, Linking, Modal, Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { VideoView, useVideoPlayer } from 'expo-video';
import { api, serverUrl } from './api';
import { Avatar, Logo, Sheet, openInMaps, useKeyboardSpace } from './components';
import { useApp } from './AppContext';
import { currentPosition, nameHere } from './places';
import MapPicker from './MapPicker';
import { chatTheme, colors } from './theme';
import { clock, useVoice } from './voice';
import Review, { toRows } from './Review';

// The chat look follows the app theme and dark mode (src/theme.js, chatTheme).
export const CHAT = chatTheme;
const POLL_MS = 5000; // each check is a database read, so not too often
const MAX_VIDEO_MB = 40;
const MAX_FILE_MB = 15;
const DOC_TYPES = [
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain', 'text/csv', 'application/zip',
];

export const full = (url) => (url && url.startsWith('/') ? `${serverUrl()}${url}` : url);
const hhmm = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
function dayLabel(iso) {
  const d = new Date(iso);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((t - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
const secs = (s) => clock(Math.round(s || 0));
const stamp = (m) => m.updated || m.created;
const sizeText = (b) => (!b ? '' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const extOf = (name) => ((name || '').includes('.') ? name.split('.').pop().toUpperCase() : 'FILE');
const FILE_ICON = { PDF: 'document-text', DOC: 'document', DOCX: 'document', XLS: 'grid', XLSX: 'grid', CSV: 'grid', PPT: 'easel', PPTX: 'easel', ZIP: 'archive', TXT: 'reader' };
const REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];
const BOT = 'remino';
const BOT_CALL = /^\s*(@\s*remino\b|\/(remind|bill|task|ask|due|help)\b)/i;          // Remino answers these
const BOT_ADDS = /^\s*(@\s*remino\s+(remind|add|create|set|new)\b|\/(remind|bill|task)\s+\S)/i; // these add an item
const CAT_ICON = { bill: 'receipt-outline', exam: 'school-outline', task: 'checkmark-circle-outline', grocery: 'cart-outline', subscription: 'card-outline',
  warranty: 'shield-checkmark-outline', food: 'nutrition-outline', document: 'document-text-outline', appointment: 'calendar-outline' };
const itemWhen = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'No date');

/** Merge new messages into the list by id (newer copies win), oldest first. */
function merge(prev, incoming, replace) {
  const map = new Map((replace ? prev.filter((m) => m.pending) : prev).map((m) => [m.id, m]));
  incoming.forEach((m) => map.set(m.id, m));
  return [...map.values()].sort((a, b) => (a.created < b.created ? -1 : 1));
}

function nameOf(uid, byUid, me) {
  if (uid === BOT) return 'Remino AI';
  if (uid === me) return 'You';
  return (byUid[uid] && byUid[uid].name) || 'Someone';
}

/** Short text for a message: the chat list, reply bars and alerts. */
export function previewText(m) {
  if (!m) return '';
  if (m.deleted) return 'This message was deleted';
  if (m.kind === 'item') return `Shared: ${(m.item && m.item.title) || 'an item'}`;
  if (m.kind === 'file') return `Document: ${m.file_name || m.name || 'file'}`;
  if (m.kind === 'location') return `Location${m.location && m.location.label ? `: ${m.location.label}` : ''}`;
  return m.text || { image: 'Photo', video: 'Video', voice: 'Voice note' }[m.kind] || '';
}

export default function FamilyChat({ visible, family, me, people, peer, onClose }) {
  const fid = family && family.id;
  const withUid = peer || '';
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [attach, setAttach] = useState(false);
  const [menuFor, setMenuFor] = useState(null);
  const [photo, setPhoto] = useState(null);   // full-screen photo
  const [video, setVideo] = useState(null);   // full-screen video
  const [mapOpen, setMapOpen] = useState(false);
  const [reading, setReading] = useState(null);   // 'Reading the photo...' while Add to reminder works
  const [review, setReview] = useState(null);     // reminders found in a message, to check before saving
  const keyboard = useKeyboardSpace();
  const voice = useVoice({ maxSeconds: 180 });
  const latest = useRef(null);
  const tick = useRef(0);
  const [replyTo, setReplyTo] = useState(null);       // message being answered
  const [live, setLive] = useState({ typing: [], reads: {} });
  const [shareOpen, setShareOpen] = useState(false);
  const lastTyping = useRef(0);
  const lastRead = useRef('');
  const input = useRef(null);
  const { reminders = [], reload } = useApp();

  const byUid = useMemo(() => Object.fromEntries((people || []).map((p) => [p.uid, p])), [people]);
  const ai = withUid === BOT;                        // the private chat with Remino AI
  const other = withUid && !ai ? byUid[withUid] : null;     // the person in a private chat
  const otherName = ai ? 'Remino AI' : other ? other.name : 'Family member';
  const group = !withUid;

  // ------------------------------------------------------------ loading
  const load = useCallback(async (replace) => {
    if (!fid) return;
    try {
      const [list, state] = await Promise.all([
        api.chatMessages(fid, replace ? null : latest.current, withUid),
        api.chatState(fid, withUid).catch(() => null),
      ]);
      setMessages((prev) => merge(prev, list, replace));
      if (state) setLive(state);
    } catch {} finally { setLoading(false); }
  }, [fid, withUid]);

  useEffect(() => {
    if (!visible || !fid) return undefined;
    setMessages([]); setLoading(true); latest.current = null; tick.current = 0; lastRead.current = ''; setReplyTo(null);
    load(true);
    const t = setInterval(() => { tick.current += 1; load(tick.current % 60 === 0); }, POLL_MS); // changes come as they happen; a full refresh every 5 min
    const key = `${fid}:${withUid}`;
    global.__REMINO_CHAT_OPEN = key;   // no notification banners for this chat while it is on screen
    return () => { clearInterval(t); if (global.__REMINO_CHAT_OPEN === key) global.__REMINO_CHAT_OPEN = null; };
  }, [visible, fid, withUid, load]);

  useEffect(() => {
    const sent = messages.filter((m) => !m.pending);
    const last = sent.length ? sent[sent.length - 1].created : null;
    latest.current = sent.reduce((a, m) => (stamp(m) > (a || '') ? stamp(m) : a), null);   // newest change seen
    if (visible && last && fid && last > lastRead.current) {   // read up to here: unread counts and "Seen"
      lastRead.current = last;
      api.chatRead(fid, last, withUid).then((s) => s && setLive(s)).catch(() => {});
    }
  }, [messages, visible, fid, withUid]);

  // Remino AI added a reminder (a card from it): refresh the Timeline and Home.
  const aiCards = ai ? messages.filter((m) => m.sender === BOT && m.kind === 'item').length : 0;
  const seenCards = useRef(-1);
  useEffect(() => {
    if (!ai) return;
    if (seenCards.current >= 0 && aiCards > seenCards.current && reload) reload();
    seenCards.current = aiCards;
  }, [ai, aiCards, reload]);
  useEffect(() => { seenCards.current = -1; }, [withUid, visible]);

  // ------------------------------------------------------------ sending
  const addPending = (m) => { setMessages((prev) => [...prev, m]); return m.id; };
  const settle = (tmp, real) => setMessages((prev) => merge(prev.filter((m) => m.id !== tmp), real ? [real] : [], false));
  const tmpId = () => `tmp-${Date.now()}-${Math.round(Math.random() * 1000)}`;

  const replyBits = () => (replyTo ? { reply_to: replyTo.id, reply: { id: replyTo.id, sender: replyTo.sender, kind: replyTo.kind, text: previewText(replyTo) } } : {});
  const sendText = async (value) => {
    const t = (typeof value === 'string' ? value : text).trim();
    if (!t) return;
    // "/location", "/file"...: done here on the phone, nothing is sent as text.
    const local = commands.find((c) => c.run && c.cmd === t.toLowerCase());
    if (local) { setText(''); local.run(); return; }
    if (!group && !ai && /^\/(remind|bill|task|ask|due|help)\b/i.test(t)) {
      return Alert.alert('Use it in the family chat', 'Remino commands like /remind and /bill add items for the whole family, so they work in the family group chat.');
    }
    setText('');
    const bits = replyBits();
    setReplyTo(null);
    const tmp = addPending({ id: tmpId(), kind: 'text', text: t, sender: me, created: new Date().toISOString(), pending: true, reply: bits.reply });
    try {
      settle(tmp, await api.chatSend(fid, t, bits.reply_to ? { reply_to: bits.reply_to } : {}, withUid));
      if (group && BOT_CALL.test(t)) setTimeout(() => { load(false); if (BOT_ADDS.test(t)) reload && reload(); }, 1800); // Remino answers in a moment
      if (ai) soonAnswer();
    } catch (e) { settle(tmp, null); setText(t); Alert.alert('Not sent', e.message); }
  };
  // Remino AI answers in a few seconds: look for its reply sooner than the usual 5-second check.
  const soonAnswer = () => [1500, 3500, 6500, 10000, 15000].forEach((ms) => setTimeout(() => load(false), ms));

  // Long-press > Add to reminder: the server reads the text, photo or PDF; you check it before saving.
  const addToReminder = async (m) => {
    setReading(m.kind === 'text' ? 'Reading the message...' : m.kind === 'image' ? 'Reading the photo...' : 'Reading the document...');
    try {
      const res = await api.chatExtract(fid, m.id, withUid);
      const found = res.candidates || [];
      if (!found.length) {
        return Alert.alert('No reminder found', [...(res.warnings || []), 'Remino could not find a date or a bill in it. You can add it yourself from Create.'].join('\n\n'));
      }
      setReview({ rows: toRows(found), warnings: res.warnings || [], mock: res.mock, source: m.kind === 'text' ? 'text' : 'scan',
        blank: { title: (m.text || m.file_name || '').slice(0, 60), category: 'task' } });
    } catch (e) {
      Alert.alert('Could not read it', e.message);
    } finally {
      setReading(null);
    }
  };
  const canRead = (m) => !m.deleted && !m.pending && (m.kind === 'text' || m.kind === 'image'
    || (m.kind === 'file' && /pdf|image\//i.test(`${m.mime || ''} ${m.file_name || ''}`)));

  const onType = (v) => {
    setText(v);
    if (v && Date.now() - lastTyping.current > 3000) { lastTyping.current = Date.now(); api.chatTyping(fid, withUid).catch(() => {}); }
  };
  const askRemino = () => { setText((v) => (/^\s*@remino/i.test(v) ? v : `@Remino ${v}`)); setTimeout(() => input.current && input.current.focus(), 50); };
  const shareItem = async (r) => {
    setShareOpen(false);
    const tmp = addPending({ id: tmpId(), kind: 'item', text: '', sender: me, created: new Date().toISOString(), pending: true,
      item: { id: r.id, title: r.title, category: r.category, due_at: r.due_at, amount: r.extra && r.extra.amount } });
    try { settle(tmp, await api.chatSend(fid, '', { item_id: r.id }, withUid)); } catch (e) { settle(tmp, null); Alert.alert('Not shared', e.message); }
  };
  const copyItem = async (it) => {
    try {
      await api.createReminder({ title: it.title, category: it.category || 'task', due_at: it.due_at || null, source: 'manual', extra: it.amount ? { amount: it.amount } : {} });
      reload && reload();
      Alert.alert('Added', `"${it.title}" is now on your Timeline.`);
    } catch (e) { Alert.alert('Could not add', e.message); }
  };
  const react = async (m, emoji) => {
    setMessages((prev) => prev.map((x) => {
      if (x.id !== m.id) return x;
      const r = { ...(x.reactions || {}) };
      if (r[me] === emoji) delete r[me]; else r[me] = emoji;
      return { ...x, reactions: r };
    }));
    try { const out = await api.chatReact(fid, m.id, emoji, withUid); setMessages((prev) => merge(prev, [out], false)); } catch {}
  };

  const sendMedia = async (item) => {
    const tmp = tmpId();
    addPending({ id: tmp, sender: me, created: new Date().toISOString(), pending: true, progress: 0, localUri: item.uri, file_name: item.name, ...item });
    try {
      const bits = replyBits();
      setReplyTo(null);
      const real = await api.chatSendMedia(fid, { ...item, replyTo: bits.reply_to || '' },
        (p) => setMessages((prev) => prev.map((m) => (m.id === tmp ? { ...m, progress: p } : m))), withUid);
      settle(tmp, real);
      if (ai) soonAnswer();
    } catch (e) {
      settle(tmp, null);
      Alert.alert('Not sent', e.message);
    }
  };

  const pick = async (how) => {
    const isVideo = how.includes('video');
    const camera = how.startsWith('camera');
    if (camera) {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) return Alert.alert('Camera permission is needed.');
    }
    const opts = { mediaTypes: isVideo ? ['videos'] : ['images'], quality: 0.8, videoMaxDuration: 30 };
    const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled) return;
    const a = r.assets[0];
    if (isVideo && a.fileSize && a.fileSize > MAX_VIDEO_MB * 1024 * 1024) {
      return Alert.alert('Video is too large', `Send a video under ${MAX_VIDEO_MB} MB (about 30 seconds).`);
    }
    sendMedia({ uri: a.uri, kind: isVideo ? 'video' : 'image', mime: a.mimeType, name: a.fileName, duration: a.duration ? a.duration / 1000 : 0 });
  };

  // Documents: PDF, Word, Excel, PowerPoint, text, zip.
  const pickFile = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: DOC_TYPES, copyToCacheDirectory: true, multiple: false });
      if (r.canceled || !r.assets || !r.assets[0]) return;
      const a = r.assets[0];
      if (a.size && a.size > MAX_FILE_MB * 1024 * 1024) return Alert.alert('File is too large', `Send a document under ${MAX_FILE_MB} MB.`);
      sendMedia({ uri: a.uri, kind: 'file', mime: a.mimeType, name: a.name, size: a.size || 0 });
    } catch (e) { Alert.alert('Could not open the file', e.message); }
  };

  // Location: where you are now, or a place picked on the map.
  const sendPlace = async (place) => {
    const tmp = addPending({ id: tmpId(), kind: 'location', text: '', sender: me, created: new Date().toISOString(), pending: true, location: place });
    try { settle(tmp, await api.chatSend(fid, '', { location: place }, withUid)); } catch (e) { settle(tmp, null); Alert.alert('Not sent', e.message); }
  };
  const shareHere = async () => {
    try {
      const pos = await currentPosition();
      const hit = await nameHere(pos, api.placeHere);
      const label = hit ? [hit.name, (hit.address || '').split(', ')[0]].filter((x, i, a) => x && a.indexOf(x) === i).join(', ') : '';
      const place = { lat: pos.lat, lng: pos.lng, label: (label || 'My location').slice(0, 120) };
      Alert.alert('Send your location?', `${place.label}\n\n${group ? `Everyone in ${family.name}` : otherName} will see where you are now.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Send', onPress: () => sendPlace(place) },
      ]);
    } catch (e) { Alert.alert('Could not find your location', e.message); }
  };

  // "/" commands. Remino's ones (group chat only) are sent and answered by the server; the rest run on the phone.
  const commands = [
    { cmd: '/remind', icon: 'alarm', hint: 'Add a reminder for everyone', example: 'pay rent on 5 Dec', fill: true, bot: true },
    { cmd: '/bill', icon: 'receipt', hint: 'Add a family bill with the amount', example: 'EB 1846 on 10 Dec', fill: true, bot: true },
    { cmd: '/task', icon: 'checkbox', hint: 'Add a family task', example: 'clean the water tank on Sunday', fill: true, bot: true },
    { cmd: '/due', icon: 'calendar', hint: 'What is due this week', send: true, bot: true },
    { cmd: '/ask', icon: 'sparkles', hint: 'Ask Remino about family items', example: 'which bills are unpaid?', fill: true, bot: true },
    { cmd: '/location', icon: 'location', hint: 'Share where you are now', run: shareHere },
    { cmd: '/map', icon: 'map', hint: 'Send a place from the map', run: () => setMapOpen(true) },
    { cmd: '/file', icon: 'document-text', hint: 'Send a PDF, Word or Excel file', run: pickFile },
    { cmd: '/photo', icon: 'camera', hint: 'Take a photo', run: () => pick('camera-photo') },
    { cmd: '/gallery', icon: 'images', hint: 'Send a photo from your gallery', run: () => pick('library-photo') },
    { cmd: '/share', icon: 'share-social', hint: 'Share a reminder or bill as a card', run: () => setShareOpen(true) },
    { cmd: '/help', icon: 'help-circle', hint: 'What Remino can do here', send: true, bot: true },
  ].filter((c) => group || !c.bot);
  const slashMatch = /^\/[a-z]*$/i.test(text) ? commands.filter((c) => c.cmd.startsWith(text.toLowerCase())) : [];
  const runCommand = (c) => {
    if (c.run) { setText(''); setTimeout(c.run, 50); return; }
    if (c.send) { sendText(c.cmd); return; }
    setText(`${c.cmd} `);
    setTimeout(() => input.current && input.current.focus(), 50);
  };

  const micPress = async () => {
    try {
      if (!(await voice.start())) Alert.alert('Microphone is off', 'Allow the microphone for Remino in your phone settings.');
    } catch (e) { Alert.alert('Could not record', e.message); }
  };
  const sendVoice = async () => {
    const seconds = voice.seconds;
    const uri = await voice.stop();
    if (!uri) return;
    if (seconds < 1) return Alert.alert('Too short', 'Tap the microphone, speak, then tap send.');
    sendMedia({ uri, kind: 'voice', mime: 'audio/aac', name: 'voice.aac', duration: seconds });
  };
  voice.onLimit.current = sendVoice;

  const openFile = (m) => {
    if (m.pending) return;
    Linking.openURL(full(m.url)).catch(() => Alert.alert('Could not open it', 'Install an app that opens this kind of file, then try again.'));
  };

  // ------------------------------------------------------------ voice playback (one player for the chat)
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const [playingId, setPlayingId] = useState(null);
  const playVoice = async (m) => {
    try {
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
      if (playingId === m.id) {
        if (status.playing) return player.pause();
        if (status.duration && status.currentTime >= status.duration - 0.2) await player.seekTo(0);
        return player.play();
      }
      player.replace({ uri: m.localUri || full(m.url) });
      setPlayingId(m.id);
      player.play();
    } catch (e) { Alert.alert('Could not play', e.message); }
  };
  useEffect(() => { if (!visible) { try { player.pause(); } catch {} } }, [visible, player]);

  // ------------------------------------------------------------ rows (newest at the bottom)
  const rows = useMemo(() => {
    const out = [];
    let day = null;
    messages.forEach((m) => {
      const d = dayLabel(m.created);
      if (d !== day) { out.push({ id: `day-${d}`, day: d }); day = d; }
      out.push(m);
    });
    return out.reverse(); // the list is drawn upside down so it starts at the newest message
  }, [messages]);

  const menu = menuFor ? [
    { icon: 'arrow-undo', label: 'Reply', onPress: () => { setReplyTo(menuFor); setTimeout(() => input.current && input.current.focus(), 50); } },
    ...(menuFor.kind === 'item' && menuFor.item && menuFor.sender !== me && !ai
      ? [{ icon: 'add-circle', label: 'Add to my Timeline', hint: 'Save your own copy with the same date', onPress: () => copyItem(menuFor.item) }] : []),
    ...(menuFor.kind === 'location' && menuFor.location
      ? [{ icon: 'navigate', label: 'Open in Maps', onPress: () => openInMaps({ ...menuFor.location, name: menuFor.location.label }) }] : []),
    ...(menuFor.kind === 'file' && menuFor.url ? [{ icon: 'open', label: 'Open the document', onPress: () => openFile(menuFor) }] : []),
    ...(menuFor.sender === me ? [{
      icon: 'trash', label: group ? 'Delete for everyone' : ai ? 'Delete' : 'Delete for both of you', hint: 'Shows "This message was deleted"', danger: true,
      onPress: async () => { try { const d = await api.chatDelete(fid, menuFor.id, withUid); setMessages((prev) => merge(prev, [d], false)); } catch (e) { Alert.alert('Could not delete', e.message); } },
    }] : []),
    ...(canRead(menuFor) ? [{
      icon: 'alarm', label: 'Add to reminder',
      hint: menuFor.kind === 'text' ? 'Remino reads the message and fills in the reminder' : 'Remino reads it. A bill comes with the amount to pay',
      onPress: () => addToReminder(menuFor),
    }] : []),
  ] : [];

  // "Seen": under your newest message, who has read up to it.
  const others = (people || []).filter((p) => p.uid !== me && (group || p.uid === withUid));
  const myLast = [...messages].reverse().find((m) => m.sender === me && !m.pending && !m.deleted);
  const seenBy = myLast ? others.filter((p) => (live.reads || {})[p.uid] >= myLast.created) : [];
  const seenText = !myLast || ai ? '' : !group ? (seenBy.length ? 'Seen' : 'Sent')
    : seenBy.length && seenBy.length === others.length && others.length > 1 ? 'Seen by everyone'
      : seenBy.length ? `Seen by ${seenBy.map((p) => p.name).join(', ')}` : 'Sent';
  const typingNames = (live.typing || []).map((u) => nameOf(u, byUid, me));
  const shareable = reminders.filter((r) => r.status === 'pending' && r.due_at).sort((a, b) => new Date(a.due_at) - new Date(b.due_at)).slice(0, 40);

  if (!family) return null;
  const faces = (people || []).slice(0, 3);
  const top = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 44;

  const renderItem = ({ item: m }) => {
    if (m.day) return <View style={st.dayWrap}><Text style={st.day}>{m.day}</Text></View>;
    const mine = m.sender === me;
    const bot = m.sender === BOT;
    const who = byUid[m.sender];
    const body = <Bubble m={m} mine={mine} bot={bot} names={(u) => nameOf(u, byUid, me)} playing={playingId === m.id && status.playing} progress={playingId === m.id && status.duration ? status.currentTime / status.duration : 0}
      onVoice={() => playVoice(m)} onPhoto={() => setPhoto(m.localUri || full(m.url))} onVideo={() => setVideo(m.localUri || full(m.url))}
      onItem={() => (m.item && !mine ? (ai ? Alert.alert('On your Timeline', `"${m.item.title}" is saved. Open the Timeline to change or delete it.`) : copyItem(m.item)) : null)} onFile={() => openFile(m)}
      onPlace={() => m.location && openInMaps({ ...m.location, name: m.location.label })}
      onHold={() => (!m.deleted && !m.pending ? setMenuFor(m) : null)} />;
    const counts = {};
    Object.values(m.reactions || {}).forEach((e) => { counts[e] = (counts[e] || 0) + 1; });
    const showFace = !mine && group;
    return (
      <View>
        <View style={[st.row, mine ? st.rowMine : null]}>
          {showFace ? (bot ? <View style={st.botAv}><Logo size={30} style={{ borderRadius: 15 }} /></View> : <Avatar name={who ? who.name : '?'} photo={who && who.photo} size={30} color={who ? who.color : CHAT.accent} />) : null}
          <TouchableOpacity activeOpacity={0.9} onLongPress={() => (!m.deleted && !m.pending ? setMenuFor(m) : null)} delayLongPress={350}
            style={{ maxWidth: '80%', marginLeft: showFace ? 8 : 0, alignItems: mine ? 'flex-end' : 'flex-start' }} accessibilityHint="Press and hold to reply or react">
            {showFace ? <Text style={[st.name, bot && { color: CHAT.accent }]}>{bot ? 'Remino AI' : who ? who.name : 'Someone'}</Text> : null}
            {body}
            {Object.keys(counts).length ? (
              <View style={st.reacts}>
                {Object.entries(counts).map(([e, n]) => (
                  <TouchableOpacity key={e} onPress={() => react(m, e)} style={[st.react, (m.reactions || {})[me] === e && st.reactOn]} accessibilityLabel={`${e} ${n}`}>
                    <Text style={st.reactText}>{e}{n > 1 ? ` ${n}` : ''}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
            <Text style={st.stamp}>
              {m.pending ? (m.kind !== 'text' && m.kind !== 'location' && m.kind !== 'item' ? `Sending${m.progress ? ` ${Math.round(m.progress * 100)}%` : '...'}` : 'Sending...') : hhmm(m.created)}
              {myLast && m.id === myLast.id ? `  ${seenText}` : ''}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[st.wrap, { paddingTop: top, paddingBottom: keyboard }]}>
        {/* -------------------------------------------------------- header */}
        <View style={st.head}>
          <TouchableOpacity onPress={onClose} style={st.back} accessibilityRole="button" accessibilityLabel="Back to chats">
            <Ionicons name="chevron-back" size={22} color={CHAT.ink} />
          </TouchableOpacity>
          {group ? (
            <View style={st.faces}>
              {faces.map((p, i) => (
                <View key={p.uid} style={{ marginLeft: i ? -12 : 0, borderRadius: 20, borderWidth: 2, borderColor: CHAT.head }}>
                  <Avatar name={p.name} photo={p.photo} size={36} color={p.color} />
                </View>
              ))}
            </View>
          ) : (
            <LinearGradient colors={CHAT.mine} style={st.headRing}>
              {ai ? <Logo size={38} style={{ borderRadius: 19 }} />
                : <Avatar name={otherName} photo={other && other.photo} size={38} color={(other && other.color) || CHAT.accent} />}
            </LinearGradient>
          )}
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={st.title} numberOfLines={1}>{group ? family.name : otherName}{ai ? <Text style={{ color: CHAT.accent }}>  ✦</Text> : null}</Text>
            <Text style={[st.sub, typingNames.length && { color: CHAT.accent }]} numberOfLines={1}>
              {typingNames.length
                ? (group ? `${typingNames.join(', ')} ${typingNames.length > 1 ? 'are' : 'is'} typing...` : ai ? 'thinking...' : 'typing...')
                : group ? (people || []).map((p) => p.name).join(', ') : ai ? 'Your AI assistant · answers anything' : 'Private chat'}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setAttach(true)} style={st.headBtn} accessibilityRole="button" accessibilityLabel="Send a photo, document or location">
            <Ionicons name="ellipsis-vertical" size={20} color={CHAT.ink} />
          </TouchableOpacity>
        </View>

        {/* -------------------------------------------------------- messages */}
        {loading && !messages.length ? <ActivityIndicator color={CHAT.accent} style={{ marginTop: 40 }} /> : null}
        {!loading && !messages.length && ai ? (
          <View style={st.empty}>
            <Logo size={64} style={{ borderRadius: 20, marginBottom: 14 }} />
            <Text style={st.emptyTitle}>Hi, I am Remino AI</Text>
            <Text style={st.emptyText}>Ask me anything. I can also add reminders: tell me, send a voice note, or send a photo of a bill and I will add it with the amount to pay.</Text>
            <View style={st.ideas}>
              {['What is due this week?', 'Remind me to pay the EB bill on the 10th', 'Plan my study time for tomorrow', 'Explain Ohm’s law simply'].map((q) => (
                <TouchableOpacity key={q} onPress={() => sendText(q)} style={st.idea} accessibilityRole="button" accessibilityLabel={`Ask: ${q}`}>
                  <Text style={st.ideaText}>{q}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity onPress={() => pick('camera-photo')} style={[st.idea, { flexDirection: 'row', alignItems: 'center' }]} accessibilityRole="button">
                <Ionicons name="camera-outline" size={16} color={CHAT.accent} />
                <Text style={[st.ideaText, { marginLeft: 6 }]}>Snap a bill</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
        {!loading && !messages.length && !ai ? (
          <View style={st.empty}>
            <View style={st.emptyIcon}><Ionicons name={group ? 'chatbubbles-outline' : 'lock-closed-outline'} size={30} color={CHAT.accent} /></View>
            <Text style={st.emptyTitle}>{group ? 'Say hello to your family' : `Say hello to ${otherName}`}</Text>
            <Text style={st.emptyText}>
              {group
                ? `Everyone in ${family.name} is in this chat. Send messages, photos, documents and your location. Type / for commands like /remind and /bill.`
                : `Only you and ${otherName} can see this chat. The rest of the family cannot.`}
            </Text>
          </View>
        ) : null}
        <FlatList
          data={rows}
          inverted
          keyExtractor={(m) => m.id}
          renderItem={renderItem}
          contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 10 }}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={20}
          windowSize={9}
          removeClippedSubviews
        />

        {/* -------------------------------------------------------- input */}
        {voice.recording ? (
          <View style={st.bar}>
            <View style={[st.field, { paddingLeft: 6 }]}>
              <TouchableOpacity onPress={() => voice.cancel()} style={st.fieldBtn} accessibilityRole="button" accessibilityLabel="Cancel the voice note">
                <Ionicons name="trash-outline" size={21} color={CHAT.red} />
              </TouchableOpacity>
              <View style={st.recDot} />
              <Text style={st.recText}>Recording {clock(voice.seconds)}</Text>
            </View>
            <TouchableOpacity onPress={sendVoice} accessibilityRole="button" accessibilityLabel="Send the voice note">
              <LinearGradient colors={CHAT.mine} style={st.send}><Ionicons name="paper-plane" size={20} color="#FFFFFF" /></LinearGradient>
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            {slashMatch.length ? (
              <View style={st.slash}>
                <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: 270 }}>
                  {slashMatch.map((c) => (
                    <TouchableOpacity key={c.cmd} onPress={() => runCommand(c)} style={st.slashRow} accessibilityRole="button" accessibilityLabel={`${c.cmd}: ${c.hint}`}>
                      <View style={[st.slashIcon, c.bot && { backgroundColor: CHAT.accent }]}>
                        <Ionicons name={c.icon} size={17} color={c.bot ? '#FFFFFF' : CHAT.accent} />
                      </View>
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={st.slashCmd}>{c.cmd}{c.example ? <Text style={st.slashEx}>{`  ${c.example}`}</Text> : null}</Text>
                        <Text style={st.slashHint}>{c.hint}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            ) : null}
            {replyTo ? (
              <View style={st.replyBar}>
                <View style={st.replyLine} />
                <View style={{ flex: 1 }}>
                  <Text style={st.replyWho}>Replying to {nameOf(replyTo.sender, byUid, me)}</Text>
                  <Text style={st.replyText} numberOfLines={1}>{previewText(replyTo)}</Text>
                </View>
                <TouchableOpacity onPress={() => setReplyTo(null)} hitSlop={10} accessibilityLabel="Cancel reply"><Ionicons name="close" size={20} color={CHAT.soft} /></TouchableOpacity>
              </View>
            ) : null}
            <View style={st.bar}>
              <View style={st.field}>
                <TouchableOpacity onPress={() => setAttach(true)} style={st.fieldBtn} accessibilityRole="button" accessibilityLabel="Send a photo, video, document or location">
                  <Ionicons name="add" size={24} color={CHAT.soft} />
                </TouchableOpacity>
                <TouchableOpacity onPress={pickFile} style={st.fieldBtn} accessibilityRole="button" accessibilityLabel="Attach a document">
                  <Ionicons name="attach" size={22} color={CHAT.soft} style={{ transform: [{ rotate: '45deg' }] }} />
                </TouchableOpacity>
                <TextInput ref={input} style={st.input} value={text} onChangeText={onType} placeholder={ai ? 'Ask Remino anything' : 'Message, or / for commands'} placeholderTextColor={CHAT.muted}
                  multiline maxLength={2000} accessibilityLabel="Message" />
                {group ? (
                  <TouchableOpacity onPress={askRemino} style={st.fieldBtn} accessibilityRole="button" accessibilityLabel="Ask Remino">
                    <Ionicons name="sparkles-outline" size={20} color={CHAT.accent} />
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity onPress={() => pick('camera-photo')} style={st.fieldBtn} accessibilityRole="button" accessibilityLabel="Take a photo">
                  <Ionicons name="camera-outline" size={21} color={CHAT.soft} />
                </TouchableOpacity>
              </View>
              <TouchableOpacity onPress={text.trim() ? () => sendText() : micPress} accessibilityRole="button" accessibilityLabel={text.trim() ? 'Send' : 'Record a voice note'}>
                <LinearGradient colors={CHAT.mine} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.send}>
                  <Ionicons name={text.trim() ? 'paper-plane' : 'mic'} size={21} color="#FFFFFF" />
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      <AttachSheet visible={attach} title={group ? 'Send to your family' : `Send to ${otherName}`} onClose={() => setAttach(false)} items={[
        ['camera', 'Camera', '#E0528E', () => pick('camera-photo')],
        ['images', 'Gallery', '#9B57D6', () => pick('library-photo')],
        ['document-text', 'Document', '#5B6CF0', pickFile],
        ['location', 'Location', '#18A36B', shareHere],
        ['map', 'Pick on map', '#0EA5B7', () => setMapOpen(true)],
        ['videocam', 'Record video', '#F08A24', () => pick('camera-video')],
        ['film', 'Video', '#E5484D', () => pick('library-video')],
        ['receipt', 'Reminder', '#C9A400', () => setShareOpen(true)],
        group ? ['sparkles', 'Ask Remino', CHAT.accent, askRemino] : null,
      ]} />
      <Modal visible={!!menuFor} transparent animationType="fade" onRequestClose={() => setMenuFor(null)} statusBarTranslucent>
        <TouchableOpacity style={st.menuBack} activeOpacity={1} onPress={() => setMenuFor(null)}>
          <View style={st.menuCard}>
            <View style={st.emojiRow}>
              {REACTIONS.map((e) => (
                <TouchableOpacity key={e} onPress={() => { const m = menuFor; setMenuFor(null); react(m, e); }} style={[st.emojiBtn, menuFor && (menuFor.reactions || {})[me] === e && st.reactOn]} accessibilityLabel={`React ${e}`}>
                  <Text style={{ fontSize: 26 }}>{e}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {menu.map((a) => (
              <TouchableOpacity key={a.label} onPress={() => { setMenuFor(null); a.onPress(); }} style={st.menuRow} accessibilityRole="button">
                <Ionicons name={a.icon} size={21} color={a.danger ? CHAT.red : CHAT.ink} />
                <View style={{ marginLeft: 14, flex: 1 }}>
                  <Text style={[st.menuLabel, a.danger && { color: CHAT.red }]}>{a.label}</Text>
                  {a.hint ? <Text style={st.menuHint}>{a.hint}</Text> : null}
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
      <Sheet visible={shareOpen} onClose={() => setShareOpen(false)} title={group ? 'Share with your family' : `Share with ${otherName}`}>
        {shareable.length ? shareable.map((r) => (
          <TouchableOpacity key={r.id} onPress={() => shareItem(r)} style={st.pickRow} accessibilityRole="button">
            <Ionicons name={CAT_ICON[r.category] || 'checkmark-circle-outline'} size={22} color={colors.pinkDeep} />
            <View style={{ marginLeft: 12, flex: 1 }}>
              <Text style={st.pickTitle} numberOfLines={1}>{r.title}</Text>
              <Text style={st.pickSub}>{itemWhen(r.due_at)}{r.extra && r.extra.amount ? `, ₹${r.extra.amount}` : ''}</Text>
            </View>
          </TouchableOpacity>
        )) : <Text style={st.pickSub}>Nothing coming up to share. Add a reminder first.</Text>}
      </Sheet>
      <MapPicker visible={mapOpen} onClose={() => setMapOpen(false)}
        onConfirm={(p) => { setMapOpen(false); sendPlace({ lat: p.lat, lng: p.lng, label: (p.name || p.address || 'Pinned place').slice(0, 120) }); }} />

      <Modal visible={!!photo} transparent animationType="fade" onRequestClose={() => setPhoto(null)} statusBarTranslucent>
        <View style={st.viewer}>
          {photo ? <Image source={{ uri: photo }} style={{ width: '100%', height: '80%' }} resizeMode="contain" accessibilityLabel="Photo" /> : null}
          <TouchableOpacity onPress={() => setPhoto(null)} style={st.viewerClose} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={26} color="#FFFFFF" /></TouchableOpacity>
        </View>
      </Modal>
      {video ? <VideoViewer uri={video} onClose={() => setVideo(null)} /> : null}

      {/* Add to reminder: "Reading..." while the server reads it, then the usual check-before-saving screen. */}
      <Modal visible={!!reading} transparent animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
        <View style={st.readingBack}>
          <View style={st.readingCard} accessibilityLiveRegion="polite">
            <ActivityIndicator color={CHAT.accent} size="large" />
            <Text style={st.readingText}>{reading}</Text>
            <Text style={st.readingHint}>A bill photo can take up to half a minute.</Text>
          </View>
        </View>
      </Modal>
      <Modal visible={!!review} animationType="slide" onRequestClose={() => setReview(null)} statusBarTranslucent>
        {review ? (
          <Review
            title="Add to reminder"
            subtitle="Remino read this from the chat. Nothing is saved until you approve it. Check the date and the amount to pay."
            initial={review.rows}
            warnings={review.warnings}
            mock={review.mock}
            source={review.source}
            blank={review.blank}
            onCancel={() => setReview(null)}
            onSaved={() => setReview(null)}
          />
        ) : null}
      </Modal>
    </Modal>
  );
}

/** What to send: a grid of round icons (like a messaging app), so every choice fits on a small phone. */
function AttachSheet({ visible, title, items, onClose }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} accessibilityLabel="Close" />
        <View style={st.attach}>
          <View style={st.attachHandle} />
          <Text style={st.attachTitle}>{title}</Text>
          <View style={st.attachGrid}>
            {items.filter(Boolean).map(([icon, label, tint, run]) => (
              <TouchableOpacity key={label} style={st.attachItem} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={label}
                onPress={() => { onClose(); setTimeout(run, 250); }}>
                <View style={[st.attachIcon, { backgroundColor: tint }]}><Ionicons name={icon} size={24} color="#FFFFFF" /></View>
                <Text style={st.attachLabel} numberOfLines={1}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ------------------------------------------------------------ map preview for a shared location
// Four map tiles around the spot (Esri street map: no key needed), with a pin in the middle.
const Z = 15;
const TILE = 256;
const tileUrl = (x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${Z}/${y}/${x}`;
function MapPreview({ lat, lng, width = 230, height = 130 }) {
  const n = 2 ** Z;
  const xf = ((lng + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const yf = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const tx = Math.floor(xf); const ty = Math.floor(yf);
  const px = (xf - tx) * TILE; const py = (yf - ty) * TILE;
  const x0 = px < TILE / 2 ? tx - 1 : tx; const y0 = py < TILE / 2 ? ty - 1 : ty;
  const cx = (tx - x0) * TILE + px; const cy = (ty - y0) * TILE + py;
  return (
    <View style={{ width, height, overflow: 'hidden', borderRadius: 14, backgroundColor: '#E8E4DA' }}>
      <View style={{ position: 'absolute', left: width / 2 - cx, top: height / 2 - cy, width: TILE * 2, height: TILE * 2 }}>
        {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => (
          <Image key={`${dx}${dy}`} source={{ uri: tileUrl(x0 + dx, y0 + dy) }} style={{ position: 'absolute', left: dx * TILE, top: dy * TILE, width: TILE, height: TILE }} />
        ))}
      </View>
      <View style={{ position: 'absolute', left: width / 2 - 16, top: height / 2 - 32 }} pointerEvents="none">
        <Ionicons name="location" size={32} color={CHAT.accent} />
      </View>
    </View>
  );
}

function Bubble({ m, mine, bot, names, playing, progress, onVoice, onPhoto, onVideo, onItem, onFile, onPlace, onHold }) {
  // Photos, videos, voice notes, documents, places and item cards each have their own tap, which
  // would swallow the long-press. Passing onHold to them keeps Reply / React / Delete working on every kind.
  const hold = { onLongPress: onHold, delayLongPress: 350 };
  const ink = mine ? '#FFFFFF' : CHAT.ink;
  const softInk = mine ? 'rgba(255,255,255,0.82)' : CHAT.muted;
  const inner = (() => {
    if (m.deleted) return <Text style={[st.text, st.deleted, { color: softInk }]}>This message was deleted</Text>;
    if (m.kind === 'image') {
      return (
        <TouchableOpacity {...hold} onPress={onPhoto} disabled={m.pending} activeOpacity={0.9} accessibilityRole="imagebutton" accessibilityLabel="Photo. Open">
          <Image source={{ uri: m.localUri || full(m.url) }} style={st.photo} resizeMode="cover" />
          {m.text ? <Text style={[st.text, { marginTop: 6, color: ink }]}>{m.text}</Text> : null}
        </TouchableOpacity>
      );
    }
    if (m.kind === 'video') {
      return (
        <TouchableOpacity {...hold} onPress={onVideo} disabled={m.pending} activeOpacity={0.9} style={st.videoBox} accessibilityRole="button" accessibilityLabel="Video. Play">
          <View style={st.play}><Ionicons name="play" size={26} color="#FFFFFF" /></View>
          <Text style={st.videoText}>Video{m.duration_s ? `, ${secs(m.duration_s)}` : ''}</Text>
        </TouchableOpacity>
      );
    }
    if (m.kind === 'voice') {
      return (
        <TouchableOpacity {...hold} onPress={onVoice} disabled={m.pending} activeOpacity={0.85} style={st.voice} accessibilityRole="button" accessibilityLabel={playing ? 'Pause voice note' : 'Play voice note'}>
          <View style={[st.voiceBtn, { backgroundColor: mine ? '#FFFFFF' : CHAT.accent }]}><Ionicons name={playing ? 'pause' : 'play'} size={18} color={mine ? CHAT.accent : '#FFFFFF'} /></View>
          <View style={st.wave}>
            {WAVE.map((h, i) => (
              <View key={i} style={[st.waveBar, { height: h, backgroundColor: i / WAVE.length <= progress ? (mine ? '#FFFFFF' : CHAT.accent) : (mine ? 'rgba(255,255,255,0.45)' : CHAT.waveOff) }]} />
            ))}
          </View>
          <Text style={[st.voiceTime, { color: ink }]}>{secs(m.duration_s)}</Text>
        </TouchableOpacity>
      );
    }
    if (m.kind === 'file') {
      const name = m.file_name || m.name || 'Document';
      const ext = extOf(name);
      return (
        <TouchableOpacity {...hold} onPress={onFile} disabled={m.pending} activeOpacity={0.85} style={[st.file, { backgroundColor: mine ? 'rgba(255,255,255,0.18)' : CHAT.accentSoft }]}
          accessibilityRole="button" accessibilityLabel={`Document ${name}. Open`}>
          <View style={[st.fileIcon, { backgroundColor: mine ? '#FFFFFF' : CHAT.accent }]}>
            <Ionicons name={FILE_ICON[ext] || 'document'} size={20} color={mine ? CHAT.accent : '#FFFFFF'} />
          </View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={[st.fileName, { color: ink }]} numberOfLines={2}>{name}</Text>
            <Text style={[st.fileSub, { color: softInk }]}>{[ext, sizeText(m.size)].filter(Boolean).join(', ')}</Text>
          </View>
          {!m.pending ? <Ionicons name="download-outline" size={20} color={ink} style={{ marginLeft: 8 }} /> : null}
        </TouchableOpacity>
      );
    }
    if (m.kind === 'location' && m.location) {
      const p = m.location;
      return (
        <TouchableOpacity {...hold} onPress={onPlace} disabled={m.pending} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={`Location ${p.label || ''}. Open in Maps`}>
          <MapPreview lat={p.lat} lng={p.lng} />
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
            <Ionicons name="location" size={16} color={ink} />
            <Text style={[st.placeLabel, { color: ink }]} numberOfLines={2}>{p.label || 'Location'}</Text>
          </View>
          <Text style={[st.placeOpen, { color: softInk }]}>Tap to open in Maps</Text>
        </TouchableOpacity>
      );
    }
    if (m.kind === 'item' && m.item) {
      const it = m.item;
      return (
        <View>
          <TouchableOpacity {...hold} onPress={mine ? undefined : onItem} disabled={m.pending} activeOpacity={0.85} style={st.itemCard} accessibilityRole="button"
            accessibilityLabel={`${it.title}, ${itemWhen(it.due_at)}${mine ? '' : '. Tap to add it to your Timeline'}`}>
            <View style={st.itemIcon}><Ionicons name={CAT_ICON[it.category] || 'checkmark-circle-outline'} size={20} color="#1A1B21" /></View>
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={st.itemTitle} numberOfLines={2}>{it.title}</Text>
              <Text style={st.itemSub}>{itemWhen(it.due_at)}</Text>
              {it.amount ? <Text style={st.itemAmt}>₹{Number(it.amount).toLocaleString('en-IN')}</Text> : null}
              {!mine ? <Text style={st.itemHint}>{it.visibility === 'shared' ? 'On the Family tab for everyone' : 'Tap to add it to your Timeline'}</Text> : null}
            </View>
          </TouchableOpacity>
          {m.text ? <Text style={[st.text, { marginTop: 6, color: ink }]}>{m.text}</Text> : null}
        </View>
      );
    }
    return <Text style={[st.text, { color: ink }]}>{m.text}</Text>;
  })();
  const quote = m.reply && !m.deleted ? (
    <View style={[st.quote, { backgroundColor: mine ? 'rgba(0,0,0,0.16)' : CHAT.quote, borderLeftColor: mine ? '#FFFFFF' : CHAT.accent }]}>
      <Text style={[st.quoteWho, { color: mine ? '#FFFFFF' : CHAT.accent }]}>{names(m.reply.sender)}</Text>
      <Text style={[st.quoteText, { color: mine ? 'rgba(255,255,255,0.88)' : CHAT.soft }]} numberOfLines={2}>{m.reply.text}</Text>
    </View>
  ) : null;
  if (mine) {
    return (
      <LinearGradient colors={CHAT.mine} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[st.bubble, st.bubbleMine]}>
        {quote}{inner}
      </LinearGradient>
    );
  }
  return <View style={[st.bubble, st.bubbleOther, bot && st.bubbleBot]}>{quote}{inner}</View>;
}

const WAVE = [8, 14, 10, 18, 12, 22, 16, 10, 20, 14, 8, 16, 24, 12, 18, 10, 14, 8, 12, 16];

function VideoViewer({ uri, onClose }) {
  const player = useVideoPlayer(uri, (p) => { p.play(); });
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={st.viewer}>
        <VideoView player={player} style={{ width: '100%', height: '80%' }} nativeControls contentFit="contain" />
        <TouchableOpacity onPress={onClose} style={st.viewerClose} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={26} color="#FFFFFF" /></TouchableOpacity>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: CHAT.bg },
  head: { flexDirection: 'row', alignItems: 'center', backgroundColor: CHAT.head, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: CHAT.line },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: CHAT.accentSoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  headRing: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: CHAT.accentSoft, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  faces: { flexDirection: 'row' },
  title: { color: CHAT.ink, fontSize: 17, fontWeight: '800' },
  sub: { color: CHAT.muted, fontSize: 12.5, marginTop: 1 },
  dayWrap: { alignItems: 'center', marginVertical: 12 },
  day: { color: CHAT.soft, fontSize: 12, fontWeight: '700', backgroundColor: CHAT.day, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-end', marginVertical: 4 },
  rowMine: { justifyContent: 'flex-end' },
  name: { color: CHAT.muted, fontSize: 12, fontWeight: '700', marginBottom: 3, marginLeft: 4 },
  bubble: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleMine: { borderBottomRightRadius: 6 },
  bubbleOther: { backgroundColor: CHAT.other, borderWidth: 1.2, borderColor: CHAT.otherLine, borderBottomLeftRadius: 6 },
  bubbleBot: { borderColor: CHAT.accent, backgroundColor: CHAT.accentSoft },
  text: { fontSize: 15.5, lineHeight: 21 },
  deleted: { fontStyle: 'italic' },
  stamp: { color: CHAT.muted, fontSize: 11, marginTop: 3, marginHorizontal: 4 },
  photo: { width: 220, height: 220, borderRadius: 14, backgroundColor: '#00000022' },
  videoBox: { width: 220, height: 140, borderRadius: 14, backgroundColor: '#2A2233', alignItems: 'center', justifyContent: 'center' },
  play: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' },
  videoText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', marginTop: 8 },
  voice: { flexDirection: 'row', alignItems: 'center', minWidth: 200, paddingVertical: 2 },
  voiceBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  wave: { flex: 1, flexDirection: 'row', alignItems: 'center', marginHorizontal: 10, height: 26 },
  waveBar: { width: 3, borderRadius: 2, marginHorizontal: 1.2 },
  voiceTime: { fontSize: 12.5, fontWeight: '700' },
  file: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, padding: 10, minWidth: 220 },
  fileIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  fileName: { fontSize: 14.5, fontWeight: '700' },
  fileSub: { fontSize: 12, marginTop: 2 },
  placeLabel: { fontSize: 14.5, fontWeight: '700', marginLeft: 4, flex: 1, maxWidth: 210 },
  placeOpen: { fontSize: 12, marginTop: 2, marginLeft: 20 },
  bar: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 14, backgroundColor: CHAT.bg },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: CHAT.input, borderWidth: 1.2, borderColor: CHAT.inputLine, borderRadius: 26, marginRight: 10, paddingHorizontal: 4, minHeight: 50 },
  fieldBtn: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, color: CHAT.ink, fontSize: 16, paddingVertical: 10, paddingHorizontal: 4, maxHeight: 120 },
  send: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: CHAT.red, marginHorizontal: 8 },
  recText: { color: CHAT.ink, fontSize: 15.5, fontWeight: '700' },
  empty: { alignItems: 'center', paddingHorizontal: 36, marginTop: 60 },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: CHAT.accentSoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: CHAT.ink, fontSize: 19, fontWeight: '800', marginTop: 12 },
  ideas: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 18 },
  idea: { borderWidth: 1.3, borderColor: CHAT.inputLine, backgroundColor: CHAT.head, borderRadius: 18, paddingHorizontal: 13, paddingVertical: 9, margin: 4 },
  ideaText: { color: CHAT.ink, fontSize: 13.5, fontWeight: '600' },
  readingBack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 30 },
  readingCard: { backgroundColor: CHAT.head, borderRadius: 22, paddingVertical: 26, paddingHorizontal: 30, alignItems: 'center', minWidth: 240 },
  readingText: { color: CHAT.ink, fontSize: 16.5, fontWeight: '700', marginTop: 14 },
  readingHint: { color: CHAT.muted, fontSize: 13, marginTop: 4, textAlign: 'center' },
  emptyText: { color: CHAT.muted, fontSize: 14.5, textAlign: 'center', lineHeight: 20, marginTop: 6 },
  botAv: { width: 30, height: 30, borderRadius: 15, overflow: 'hidden' },
  reacts: { flexDirection: 'row', flexWrap: 'wrap', marginTop: -6, marginHorizontal: 8 },
  react: { backgroundColor: CHAT.head, borderRadius: 12, paddingHorizontal: 7, paddingVertical: 2, marginRight: 4, borderWidth: 1, borderColor: CHAT.otherLine },
  reactOn: { backgroundColor: CHAT.accentSoft, borderColor: CHAT.accent },
  reactText: { color: CHAT.ink, fontSize: 13.5 },
  quote: { borderRadius: 10, borderLeftWidth: 3, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 6 },
  quoteWho: { fontSize: 12.5, fontWeight: '800' },
  quoteText: { fontSize: 13.5, marginTop: 1 },
  replyBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: CHAT.head, marginHorizontal: 12, marginTop: 6, borderRadius: 16, borderWidth: 1, borderColor: CHAT.inputLine, paddingHorizontal: 12, paddingVertical: 8 },
  replyLine: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: CHAT.accent, marginRight: 10 },
  replyWho: { color: CHAT.accent, fontSize: 12.5, fontWeight: '800' },
  replyText: { color: CHAT.soft, fontSize: 14, marginTop: 1 },
  itemCard: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#FCE38A', borderRadius: 16, padding: 12, minWidth: 220 },
  itemIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center' },
  itemTitle: { color: '#1A1B21', fontSize: 15.5, fontWeight: '800' },
  itemSub: { color: 'rgba(26,27,33,0.78)', fontSize: 13, marginTop: 2 },
  itemAmt: { color: '#1A1B21', fontSize: 15, fontWeight: '800', marginTop: 4 },
  itemHint: { color: 'rgba(26,27,33,0.7)', fontSize: 12, marginTop: 6, fontWeight: '600' },
  slash: { marginHorizontal: 12, marginTop: 6, backgroundColor: CHAT.head, borderRadius: 20, borderWidth: 1, borderColor: CHAT.inputLine, paddingVertical: 6, overflow: 'hidden' },
  slashRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  slashIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: CHAT.accentSoft, alignItems: 'center', justifyContent: 'center' },
  slashCmd: { color: CHAT.ink, fontSize: 15, fontWeight: '800' },
  slashEx: { color: CHAT.muted, fontSize: 13, fontWeight: '500' },
  slashHint: { color: CHAT.muted, fontSize: 12.5, marginTop: 1 },
  attach: { backgroundColor: CHAT.head, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 30 },
  attachHandle: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: CHAT.otherLine, marginBottom: 10 },
  attachTitle: { color: CHAT.ink, fontSize: 18, fontWeight: '800', marginLeft: 6, marginBottom: 14 },
  attachGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  attachItem: { width: '25%', alignItems: 'center', marginBottom: 18 },
  attachIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  attachLabel: { color: CHAT.soft, fontSize: 12.5, fontWeight: '600', marginTop: 6 },
  menuBack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  menuCard: { backgroundColor: CHAT.head, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 18, paddingBottom: 30 },
  emojiRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  emojiBtn: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: CHAT.accentSoft },
  menuRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  menuLabel: { color: CHAT.ink, fontSize: 16.5, fontWeight: '700' },
  menuHint: { color: CHAT.muted, fontSize: 13, marginTop: 1 },
  pickRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  pickTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  pickSub: { fontSize: 13.5, color: colors.muted, marginTop: 2 },
  viewer: { flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' },
  viewerClose: { position: 'absolute', top: 44, right: 18, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
});
