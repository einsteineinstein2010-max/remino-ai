// Document Vault storage: photos and PDFs of ID papers, kept ONLY on this phone.
// Files are copied into the app's own folder (the picker's copy is temporary), and the list
// of documents is saved in AsyncStorage. Nothing is sent to the server.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system';
import { Linking } from 'react-native';

const KEY = 'remino.vault.v1';

// [key, label, icon]
export const DOC_TYPES = [
  ['aadhaar', 'Aadhaar card', 'finger-print-outline'],
  ['pan', 'PAN card', 'card-outline'],
  ['licence', 'Driving licence', 'car-outline'],
  ['passport', 'Passport', 'airplane-outline'],
  ['voter', 'Voter ID', 'person-circle-outline'],
  ['rc', 'Vehicle RC', 'bicycle-outline'],
  ['insurance', 'Insurance', 'shield-outline'],
  ['certificate', 'Certificate', 'ribbon-outline'],
  ['legal', 'Legal document', 'document-lock-outline'],
  ['other', 'Other', 'document-outline'],
];
export const docType = (key) => {
  const t = DOC_TYPES.find((x) => x[0] === key) || DOC_TYPES[DOC_TYPES.length - 1];
  return { key: t[0], label: t[1], icon: t[2] };
};

// Expo SDK 54+ has File/Directory classes; older versions have copyAsync and friends.
const modern = () => !!(FS && FS.File && FS.Directory && FS.Paths);

async function keep(uri, ext) {
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  try {
    if (modern()) {
      const dir = new FS.Directory(FS.Paths.document, 'vault');
      if (!dir.exists) dir.create();
      const dest = new FS.File(dir, name);
      new FS.File(uri).copy(dest);
      return dest.uri;
    }
    if (FS.documentDirectory && FS.copyAsync) {
      const dir = `${FS.documentDirectory}vault/`;
      try { await FS.makeDirectoryAsync(dir, { intermediates: true }); } catch {}
      const to = dir + name;
      await FS.copyAsync({ from: uri, to });
      return to;
    }
  } catch {}
  return null;
}

async function drop(uri) {
  try {
    if (modern()) {
      const f = new FS.File(uri);
      if (f.exists) f.delete();
    } else if (FS.deleteAsync) {
      await FS.deleteAsync(uri, { idempotent: true });
    }
  } catch {}
}

export async function loadDocs() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

async function saveDocs(docs) {
  await AsyncStorage.setItem(KEY, JSON.stringify(docs));
  return docs;
}

/**
 * pages: [{ uri, mime }] straight from the camera or picker.
 * Returns { docs, copied } (copied false: the phone would not let Remino keep its own copy).
 */
export async function addDoc({ type, name, pages, expires, reminderId }) {
  let copied = true;
  const files = [];
  for (const p of pages) {
    const pdf = (p.mime || '').includes('pdf') || /\.pdf$/i.test(p.uri);
    const kept = await keep(p.uri, pdf ? 'pdf' : 'jpg');
    if (!kept) copied = false;
    files.push({ uri: kept || p.uri, pdf });
  }
  const doc = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    type, name, files, expires: expires || null, reminderId: reminderId || null, added: new Date().toISOString(),
  };
  const docs = await saveDocs([doc, ...(await loadDocs())]);
  return { docs, copied };
}

export async function deleteDoc(id) {
  const docs = await loadDocs();
  const doc = docs.find((d) => d.id === id);
  if (doc) for (const f of doc.files) await drop(f.uri);
  return saveDocs(docs.filter((d) => d.id !== id));
}

/** Delete account: remove every saved file and the list. */
export async function clearVault() {
  const docs = await loadDocs();
  for (const d of docs) for (const f of d.files) await drop(f.uri);
  try { await AsyncStorage.removeItem(KEY); } catch {}
}

/** Open a saved PDF in the phone's PDF viewer. Returns false when the phone cannot. */
export async function openPdf(uri) {
  try {
    let target = uri;
    if (modern()) {
      const f = new FS.File(uri);
      if (f.contentUri) target = f.contentUri;
    } else if (FS.getContentUriAsync) {
      target = await FS.getContentUriAsync(uri);
    }
    await Linking.openURL(target);
    return true;
  } catch {
    return false;
  }
}
