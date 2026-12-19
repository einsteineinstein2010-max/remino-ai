// Document Vault (My Life > Home): photos of Aadhaar, PAN, licence and other papers, kept on
// this phone only, plus the renewal dates Remino reminds you about.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Image, Modal, Platform, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { api } from '../api';
import { useApp } from '../AppContext';
import ReminderForm from '../ReminderForm';
import {
  BOTTOM_SPACE, Button, Card, DateTimeSheet, Field, Panel, Pill, ReminderCard, Screen, SectionTitle, Sheet, TopBar, dayDiff, s,
} from '../components';
import { DOC_TYPES, addDoc, deleteDoc, docType, loadDocs, openPdf } from '../vault';
import { colors, fonts } from '../theme';
import { MIN_LENGTH, checkPassword, hasLock, removePassword, setPassword } from '../vaultLock';

const RENEWALS = ['document', 'renewal', 'vehicle'];
const crop = true; // the Android crop screen is free-form
const picking = { now: false };   // the camera or a file picker is open (it does not lock the Vault)
const whilePicking = async (fn) => { picking.now = true; try { return await fn(); } finally { setTimeout(() => { picking.now = false; }, 1500); } };

const fmtDay = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

async function takePhoto() {
  const p = await ImagePicker.requestCameraPermissionsAsync();
  if (!p.granted) { Alert.alert('Camera permission is needed to photograph documents.'); return null; }
  const r = await ImagePicker.launchCameraAsync({ quality: 0.85, allowsEditing: crop });
  return r.canceled ? null : r.assets.map((a) => ({ uri: a.uri, mime: a.mimeType || 'image/jpeg' }));
}
async function pickPhotos() {
  const r = await ImagePicker.launchImageLibraryAsync({ quality: 0.85, allowsMultipleSelection: true, selectionLimit: 4 });
  return r.canceled ? null : r.assets.map((a) => ({ uri: a.uri, mime: a.mimeType || 'image/jpeg' }));
}
async function pickPdf() {
  const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
  return r.canceled ? null : [{ uri: r.assets[0].uri, mime: 'application/pdf', name: r.assets[0].name }];
}

/**
 * v0.25: the Vault can have a password. With one, the Vault asks for it every time it opens,
 * and locks again when you leave the app.
 */
export default function VaultScreen({ onBack }) {
  const [state, setState] = useState('checking');   // checking | locked | open
  const [locked, setLocked] = useState(false);      // a password is set

  const refresh = useCallback(async () => {
    const on = await hasLock();
    setLocked(on);
    return on;
  }, []);
  useEffect(() => { refresh().then((on) => setState(on ? 'locked' : 'open')); }, [refresh]);
  // Lock again after 20 seconds away from the app. The camera and file pickers also leave the
  // app for a moment, so they never lock it.
  const away = useRef(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (a) => {
      if (a !== 'active') { if (!picking.now) away.current = Date.now(); return; }
      const gone = away.current ? Date.now() - away.current : 0;
      away.current = 0;
      if (gone > 20000 && !picking.now) hasLock().then((on) => { if (on) setState('locked'); });
    });
    return () => sub.remove();
  }, []);

  if (state === 'checking') return <Screen><TopBar title="Document Vault" onBack={onBack} /><ActivityIndicator color={colors.pink} style={{ marginTop: 60 }} /></Screen>;
  if (state === 'locked') return <LockGate onBack={onBack} onOpen={() => setState('open')} onReset={() => { refresh(); setState('open'); }} />;
  return <VaultInside onBack={onBack} locked={locked} onLockChanged={refresh} onLockNow={() => setState('locked')} />;
}

function LockGate({ onBack, onOpen, onReset }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const unlock = async () => {
    if (!pw) return;
    setBusy(true);
    const r = await checkPassword(pw);
    setBusy(false);
    if (r.ok) return onOpen();
    setPw('');
    setMsg(r.wait ? `Too many wrong tries. Wait ${r.wait} seconds, then try again.` : `Wrong password. ${r.left} ${r.left === 1 ? 'try' : 'tries'} left before a short wait.`);
  };
  const forgot = () => Alert.alert('Forgot the password?', 'The password is kept only on this phone and cannot be recovered. You can reset the Vault: this DELETES every document saved in it. Renewal reminders stay.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Reset the Vault', style: 'destructive', onPress: () => Alert.alert('Delete all Vault documents?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete and reset', style: 'destructive', onPress: async () => {
        const docs = await loadDocs();
        for (const d of docs) { try { await deleteDoc(d.id); } catch {} }
        await removePassword();
        onReset();
      } },
    ]) },
  ]);
  return (
    <Screen>
      <TopBar title="Document Vault" onBack={onBack} />
      <ScrollView contentContainerStyle={local.gate} keyboardShouldPersistTaps="handled">
        <View style={local.gateIcon}><Ionicons name="lock-closed" size={34} color={colors.pinkDeep} /></View>
        <Text style={local.gateTitle}>The Vault is locked</Text>
        <Text style={local.gateText}>Enter your Vault password to see your documents.</Text>
        <Field value={pw} onChangeText={(v) => { setPw(v); setMsg(''); }} placeholder="Vault password" secureTextEntry autoFocus
          autoCapitalize="none" autoCorrect={false} onSubmitEditing={unlock} returnKeyType="done" accessibilityLabel="Vault password" style={{ textAlign: 'center' }} />
        {msg ? <Text style={local.gateMsg} accessibilityLiveRegion="polite">{msg}</Text> : null}
        <Button title={busy ? 'Checking...' : 'Unlock'} icon="lock-open-outline" onPress={unlock} disabled={busy || !pw} />
        <Button kind="ghost" title="Forgot the password?" onPress={forgot} style={{ marginTop: 10 }} />
      </ScrollView>
    </Screen>
  );
}

/** Set, change or remove the Vault password. mode: 'set' | 'change' | 'remove' */
function PasswordSheet({ mode, onClose, onDone }) {
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setCur(''); setPw(''); setAgain(''); }, [mode]);
  const save = async () => {
    if (mode !== 'set') {
      const r = await checkPassword(cur);
      if (!r.ok) return Alert.alert('Wrong password', r.wait ? `Wait ${r.wait} seconds, then try again.` : 'The current password is not right.');
    }
    if (mode === 'remove') {
      await removePassword();
      onDone('The Vault password is removed. Anyone with this phone can open the Vault.');
      return;
    }
    if (pw.length < MIN_LENGTH) return Alert.alert('Too short', `Use at least ${MIN_LENGTH} characters or numbers.`);
    if (pw !== again) return Alert.alert('Passwords do not match', 'Type the same password twice.');
    setBusy(true);
    try { await setPassword(pw); onDone(mode === 'set' ? 'The Vault is locked with your password. Remember it: it cannot be recovered.' : 'Password changed.'); }
    catch (e) { Alert.alert('Not saved', e.message); }
    finally { setBusy(false); }
  };
  const title = mode === 'set' ? 'Lock the Vault' : mode === 'change' ? 'Change the password' : 'Remove the password';
  return (
    <Sheet visible={!!mode} onClose={onClose} title={title}>
      {mode !== 'set' ? <Field label="Current password" value={cur} onChangeText={setCur} secureTextEntry autoCapitalize="none" autoCorrect={false} /> : null}
      {mode !== 'remove' ? (
        <>
          <Field label={mode === 'set' ? 'New password' : 'New password'} value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" autoCorrect={false}
            placeholder={`At least ${MIN_LENGTH} characters or numbers`} />
          <Field label="Type it again" value={again} onChangeText={setAgain} secureTextEntry autoCapitalize="none" autoCorrect={false} onSubmitEditing={save} />
          <Text style={local.pwNote}>The password stays on this phone. If you forget it, the Vault can only be reset, which deletes its documents.</Text>
        </>
      ) : null}
      <Button title={busy ? 'Saving...' : mode === 'remove' ? 'Remove the password' : 'Save password'} kind={mode === 'remove' ? 'danger' : 'primary'} onPress={save} disabled={busy} />
    </Sheet>
  );
}

function VaultInside({ onBack, locked, onLockChanged, onLockNow }) {
  const [pwMode, setPwMode] = useState(null);
  const { reminders, reload } = useApp();
  const [docs, setDocs] = useState([]);
  const [draft, setDraft] = useState(null);   // pages picked, waiting for a name and type
  const [viewing, setViewing] = useState(null);
  const [adding, setAdding] = useState(false); // renewal date form

  useEffect(() => { loadDocs().then(setDocs); }, []);

  const start = async (how) => {
    const pages = await whilePicking(() => (how === 'camera' ? takePhoto() : how === 'pdf' ? pickPdf() : pickPhotos()));
    if (pages && pages.length) setDraft({ pages });
  };
  const upload = () => Alert.alert('Upload a document', 'Pick photos from your gallery, or a PDF such as a DigiLocker copy.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'PDF', onPress: () => start('pdf') },
    { text: 'Photos', onPress: () => start('photos') },
  ]);

  const renewals = reminders.filter((r) => RENEWALS.includes(r.category) && r.status === 'pending')
    .sort((a, b) => new Date(a.due_at || 8.64e15) - new Date(b.due_at || 8.64e15));
  const done = async (r) => { try { await api.updateReminder(r.id, { status: 'done' }); reload(); } catch (e) { Alert.alert('Error', e.message); } };

  return (
    <Screen>
      <TopBar title="Document Vault" onBack={onBack} />
      <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
        <View style={local.lock}>
          <Ionicons name="lock-closed" size={18} color={colors.ok} />
          <Text style={local.lockText}>Saved only on this phone. Document photos are never uploaded to the server.</Text>
        </View>

        <View style={local.pwCard}>
          <Ionicons name={locked ? 'key' : 'key-outline'} size={22} color={colors.pinkDeep} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={local.pwTitle}>{locked ? 'Password lock is on' : 'Add a password'}</Text>
            <Text style={local.pwText}>{locked ? 'The Vault asks for it every time it opens.' : 'Ask for a password before anyone can open these documents.'}</Text>
            <View style={local.pwRow}>
              {locked ? (
                <>
                  <Pill small icon="lock-closed-outline" label="Lock now" onPress={onLockNow} />
                  <Pill small label="Change" onPress={() => setPwMode('change')} />
                  <Pill small label="Remove" onPress={() => setPwMode('remove')} />
                </>
              ) : <Pill small icon="lock-closed-outline" label="Set a password" onPress={() => setPwMode('set')} />}
            </View>
          </View>
        </View>

        <View style={local.actions}>
          <TouchableOpacity onPress={() => start('camera')} activeOpacity={0.85} style={[local.action, { backgroundColor: colors.pink }]} accessibilityRole="button" accessibilityLabel="Take a photo of a document">
            <Ionicons name="camera" size={26} color="#FFFFFF" />
            <Text style={[local.actionTitle, { color: '#FFFFFF' }]}>Take a photo</Text>
            <Text style={[local.actionHint, { color: 'rgba(255,255,255,0.85)' }]}>Front, then the back</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={upload} activeOpacity={0.85} style={local.action} accessibilityRole="button" accessibilityLabel="Upload a document">
            <Ionicons name="cloud-upload-outline" size={26} color={colors.pinkDeep} />
            <Text style={local.actionTitle}>Upload</Text>
            <Text style={local.actionHint}>Photos or a PDF</Text>
          </TouchableOpacity>
        </View>

        <SectionTitle count={docs.length || undefined}>Your documents</SectionTitle>
        {docs.length ? (
          <View style={local.grid}>
            {docs.map((d) => <DocTile key={d.id} doc={d} onPress={() => setViewing(d)} />)}
          </View>
        ) : (
          <View style={local.empty}>
            <Ionicons name="folder-open-outline" size={30} color={colors.faint} />
            <Text style={local.emptyText}>Keep your Aadhaar card, PAN card, driving licence, certificates and legal papers here, ready to show when asked.</Text>
          </View>
        )}

        <SectionTitle count={renewals.length || undefined}>Renewal dates</SectionTitle>
        {renewals.length ? <Panel>{renewals.map((r) => <ReminderCard key={r.id} r={r} onDone={done} />)}</Panel> : null}
        {adding ? (
          <Card style={{ marginTop: 8 }}>
            <ReminderForm kinds={[['document', 'Renewal', true]]} noteLabel="Where is the original kept?" titlePlaceholder="Passport renewal" onSaved={() => setAdding(false)} />
            <Button kind="ghost" title="Cancel" onPress={() => setAdding(false)} />
          </Card>
        ) : (
          <Button kind="secondary" icon="calendar-outline" title="Add a renewal date" onPress={() => setAdding(true)} style={{ marginTop: renewals.length ? 10 : 0 }} />
        )}
      </ScrollView>

      <PasswordSheet mode={pwMode} onClose={() => setPwMode(null)} onDone={(text) => { setPwMode(null); onLockChanged(); Alert.alert('Vault password', text); }} />
      <AddDocSheet draft={draft} onClose={() => setDraft(null)} onSaved={(list) => { setDocs(list); setDraft(null); }} />
      <Viewer doc={viewing} onClose={() => setViewing(null)} onDeleted={(list) => { setDocs(list); setViewing(null); reload(); }} />
    </Screen>
  );
}

function expiryOf(doc) {
  if (!doc.expires) return null;
  const n = dayDiff(`${doc.expires}T00:00:00`);
  if (n < 0) return { text: `Expired ${fmtDay(doc.expires)}`, late: true };
  return { text: `Expires ${fmtDay(doc.expires)}`, late: n <= 30 };
}

function DocTile({ doc, onPress }) {
  const t = docType(doc.type);
  const first = doc.files[0];
  const exp = expiryOf(doc);
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={local.tile} accessibilityRole="button" accessibilityLabel={`${doc.name}. ${t.label}. Open`}>
      <View style={local.thumb}>
        {first && !first.pdf ? <Image source={{ uri: first.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : (
          <View style={local.pdf}><Ionicons name="document-text" size={34} color={colors.pinkDeep} /><Text style={local.pdfText}>PDF</Text></View>
        )}
        {doc.files.length > 1 ? <View style={local.pages}><Text style={local.pagesText}>{doc.files.length} pages</Text></View> : null}
      </View>
      <View style={local.tileBody}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name={t.icon} size={15} color={colors.pinkDeep} />
          <Text style={local.tileName} numberOfLines={1}>{doc.name}</Text>
        </View>
        <Text style={[local.tileSub, exp && exp.late && { color: colors.red, fontWeight: '700' }]} numberOfLines={1}>{exp ? exp.text : t.label}</Text>
      </View>
    </TouchableOpacity>
  );
}

/** Name the document, pick its type, add the back side, and an optional expiry reminder. */
function AddDocSheet({ draft, onClose, onSaved }) {
  const { reload } = useApp();
  const [pages, setPages] = useState([]);
  const [type, setType] = useState('aadhaar');
  const [name, setName] = useState('');
  const [expires, setExpires] = useState(null);
  const [remind, setRemind] = useState(true);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!draft) return;
    setPages(draft.pages); setType('aadhaar'); setName(''); setExpires(null); setRemind(true); setBusy(false);
  }, [draft]);

  const more = async (how) => {
    const extra = await whilePicking(() => (how === 'camera' ? takePhoto() : pickPhotos()));
    if (extra) setPages((p) => [...p, ...extra].slice(0, 6));
  };

  const save = async () => {
    const label = name.trim() || docType(type).label;
    setBusy(true);
    try {
      let reminderId = null;
      if (expires && remind) {
        try {
          const r = await api.createReminder({ title: `${label} expires`, category: 'document', due_at: `${expires}T00:00:00`, source: 'manual', extra: { note: 'Photo in the Document Vault' } });
          reminderId = r.id;
          reload();
        } catch (e) {
          Alert.alert('Saved without a reminder', `The expiry reminder could not be set: ${e.message}`);
        }
      }
      const out = await addDoc({ type, name: label, pages, expires, reminderId });
      if (!out.copied) Alert.alert('Saved', 'The phone did not let Remino keep its own copy, so the photo may disappear if the gallery copy is deleted.');
      onSaved(out.docs);
    } catch (e) {
      Alert.alert('Could not save', e.message);
    } finally {
      setBusy(false);
    }
  };

  const ex = expires ? expires.split('-').map(Number) : null;
  const now = new Date();
  return (
    <Sheet visible={!!draft} onClose={onClose} title="Save document">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
        {pages.map((p, i) => (
          <View key={`${p.uri}-${i}`} style={local.page}>
            {(p.mime || '').includes('pdf') ? <View style={local.pdf}><Ionicons name="document-text" size={30} color={colors.pinkDeep} /><Text style={local.pdfText}>PDF</Text></View>
              : <Image source={{ uri: p.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
            {pages.length > 1 ? (
              <TouchableOpacity onPress={() => setPages((ps) => ps.filter((_, j) => j !== i))} style={local.pageX} accessibilityLabel={`Remove page ${i + 1}`}>
                <Ionicons name="close" size={14} color="#FFFFFF" />
              </TouchableOpacity>
            ) : null}
          </View>
        ))}
        {pages.length < 6 && !(pages[0] && (pages[0].mime || '').includes('pdf')) ? (
          <TouchableOpacity onPress={() => Alert.alert('Add another page', 'For example the back of the card.', [
            { text: 'Cancel', style: 'cancel' }, { text: 'Gallery', onPress: () => more('photos') }, { text: 'Camera', onPress: () => more('camera') },
          ])} style={[local.page, local.pageAdd]} accessibilityRole="button" accessibilityLabel="Add the back side or another page">
            <Ionicons name="add" size={26} color={colors.pinkDeep} />
            <Text style={local.pageAddText}>Back side</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>

      <Text style={s.fieldLabel}>What is it?</Text>
      <View style={s.quickRow}>
        {DOC_TYPES.map(([key, label]) => <Pill key={key} small label={label} active={type === key} onPress={() => setType(key)} />)}
      </View>
      <Field label="Name" value={name} onChangeText={setName} placeholder={docType(type).label} maxLength={40} />

      <Text style={s.fieldLabel}>Expires on (optional)</Text>
      <View style={s.quickRow}>
        <Pill small icon="calendar-outline" label={expires ? fmtDay(expires) : 'Pick a date'} active={!!expires} onPress={() => setPicking(true)} />
        {expires ? <Pill small label="No expiry" onPress={() => setExpires(null)} /> : null}
      </View>
      {expires ? (
        <TouchableOpacity activeOpacity={0.8} onPress={() => setRemind(!remind)} style={local.remind}>
          <Switch value={remind} onValueChange={setRemind} trackColor={{ false: colors.lineStrong, true: colors.lavender }} thumbColor="#FFFFFF" />
          <Text style={local.remindText}>Remind me 30 days and 7 days before</Text>
        </TouchableOpacity>
      ) : null}

      <Button title={busy ? 'Saving...' : 'Save to vault'} icon="lock-closed-outline" onPress={save} disabled={busy || !pages.length} style={{ marginTop: 12 }} />
      <DateTimeSheet
        visible={picking}
        dateOnly
        value={ex ? { y: ex[0], mo: ex[1], d: ex[2], h: 9, m: 0 } : { y: now.getFullYear() + 1, mo: now.getMonth() + 1, d: now.getDate(), h: 9, m: 0 }}
        onCancel={() => setPicking(false)}
        onSave={(v) => { setPicking(false); setExpires(`${v.y}-${String(v.mo).padStart(2, '0')}-${String(v.d).padStart(2, '0')}`); }}
      />
    </Sheet>
  );
}

/** Full-screen view of a document, page by page. */
function Viewer({ doc, onClose, onDeleted }) {
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [doc]);
  const remove = useCallback(() => {
    if (!doc) return;
    Alert.alert(`Delete ${doc.name}?`, 'The photos are removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: async () => {
          if (doc.reminderId) { try { await api.deleteReminder(doc.reminderId); } catch {} }
          onDeleted(await deleteDoc(doc.id));
        },
      },
    ]);
  }, [doc, onDeleted]);
  if (!doc) return null;
  const f = doc.files[page] || doc.files[0];
  const t = docType(doc.type);
  const exp = expiryOf(doc);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={local.viewer}>
        <View style={local.vTop}>
          <TouchableOpacity onPress={onClose} style={local.vBtn} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={24} color="#FFFFFF" /></TouchableOpacity>
          <View style={{ flex: 1, marginHorizontal: 12 }}>
            <Text style={local.vName} numberOfLines={1}>{doc.name}</Text>
            <Text style={local.vSub} numberOfLines={1}>{t.label}{exp ? `, ${exp.text.toLowerCase()}` : ''}</Text>
          </View>
          <TouchableOpacity onPress={remove} style={local.vBtn} accessibilityRole="button" accessibilityLabel="Delete document"><Ionicons name="trash-outline" size={22} color="#FFFFFF" /></TouchableOpacity>
        </View>
        <View style={local.vBody}>
          {f.pdf ? (
            <View style={{ alignItems: 'center' }}>
              <Ionicons name="document-text" size={72} color="#FFFFFF" />
              <Text style={[local.vName, { marginVertical: 12 }]}>PDF document</Text>
              <Button title="Open in a PDF viewer" icon="open-outline" onPress={async () => { if (!(await openPdf(f.uri))) Alert.alert('Could not open it', 'This phone has no app that can open the PDF from here.'); }} />
            </View>
          ) : <Image source={{ uri: f.uri }} style={local.vImage} resizeMode="contain" accessibilityLabel={`${doc.name}, page ${page + 1}`} />}
        </View>
        {doc.files.length > 1 ? (
          <View style={local.vPages}>
            {doc.files.map((_, i) => (
              <TouchableOpacity key={i} onPress={() => setPage(i)} style={[local.vPage, i === page && local.vPageOn]} accessibilityRole="button" accessibilityLabel={`Page ${i + 1}`}>
                <Text style={[local.vPageText, i === page && { color: '#111111' }]}>{i === 0 ? 'Front' : i === 1 ? 'Back' : `Page ${i + 1}`}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const local = StyleSheet.create({
  gate: { padding: 24, paddingTop: 40, alignItems: 'stretch' },
  gateIcon: { alignSelf: 'center', width: 76, height: 76, borderRadius: 38, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  gateTitle: { fontSize: 22, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  gateText: { fontSize: 15, color: colors.muted, textAlign: 'center', marginTop: 6, marginBottom: 22 },
  gateMsg: { color: colors.red, fontSize: 14, textAlign: 'center', marginBottom: 12 },
  pwCard: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: colors.surface, borderRadius: 20, padding: 14, marginTop: 12, borderWidth: 1, borderColor: colors.line },
  pwTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  pwText: { fontSize: 13.5, color: colors.muted, marginTop: 2 },
  pwRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 },
  pwNote: { fontSize: 13, color: colors.muted, marginBottom: 14, lineHeight: 18 },
  content: { paddingHorizontal: 20, paddingBottom: BOTTOM_SPACE },
  lock: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.okSoft, borderRadius: 16, padding: 12 },
  lockText: { flex: 1, marginLeft: 10, fontSize: 13.5, color: colors.ink, lineHeight: 19, fontWeight: '600' },
  actions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  action: { width: '48.5%', backgroundColor: colors.surface, borderRadius: 22, padding: 16 },
  actionTitle: { fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: 10 },
  actionHint: { fontSize: 13, color: colors.muted, marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  tile: { width: '48.5%', backgroundColor: colors.surface, borderRadius: 20, overflow: 'hidden', marginBottom: 10 },
  thumb: { height: 104, backgroundColor: colors.tint, overflow: 'hidden' },
  pdf: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pinkSoft },
  pdfText: { fontSize: 12, fontWeight: '800', color: colors.pinkDeep, marginTop: 2 },
  pages: { position: 'absolute', right: 8, top: 8, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  pagesText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' },
  tileBody: { padding: 12 },
  tileName: { flex: 1, fontSize: 15, fontWeight: '800', color: colors.ink, marginLeft: 6 },
  tileSub: { fontSize: 12.5, color: colors.muted, marginTop: 3 },
  empty: { backgroundColor: colors.surface, borderRadius: 20, padding: 18, alignItems: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.lineStrong },
  emptyText: { fontSize: 14.5, color: colors.muted, textAlign: 'center', lineHeight: 20, marginTop: 8 },
  page: { width: 92, height: 120, borderRadius: 14, overflow: 'hidden', marginRight: 10, backgroundColor: colors.tint },
  pageX: { position: 'absolute', right: 6, top: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' },
  pageAdd: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.lineStrong, backgroundColor: colors.surface },
  pageAddText: { fontSize: 12.5, fontWeight: '700', color: colors.pinkDeep, marginTop: 4 },
  remind: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.lavenderSoft, borderRadius: 16, paddingVertical: 6, paddingHorizontal: 8, marginBottom: 4 },
  remindText: { marginLeft: 8, color: colors.ink, fontSize: 14.5, fontWeight: '600', flex: 1 },
  viewer: { flex: 1, backgroundColor: '#0E0E12', paddingTop: Platform.OS === 'android' ? 36 : 54 },
  vTop: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  vBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  vName: { fontFamily: fonts.serif, color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  vSub: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginTop: 2 },
  vBody: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 12 },
  vImage: { width: '100%', height: '100%' },
  vPages: { flexDirection: 'row', justifyContent: 'center', paddingBottom: 36 },
  vPage: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', marginHorizontal: 5 },
  vPageOn: { backgroundColor: '#FFFFFF' },
  vPageText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
});
