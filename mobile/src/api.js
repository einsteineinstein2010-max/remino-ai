import { API_URL } from './config';
import { currentPrefs } from './prefs';

/** The server in use: the one typed in Profile > Server address, else the one in config.js. */
export const serverUrl = () => ((currentPrefs().server || '').trim().replace(/\/+$/, '') || API_URL);
import { getIdToken } from './auth';
import * as ImageManipulator from 'expo-image-manipulator';

/** A 12 MP phone photo is 3-6 MB. Shrinking to 1600 px wide (about 300 KB) uploads and reads much faster. */
export async function shrinkForScan(uri) {
  try {
    const IM = ImageManipulator;
    if (IM.ImageManipulator && IM.ImageManipulator.manipulate) {
      const ctx = IM.ImageManipulator.manipulate(uri);
      ctx.resize({ width: 1600 });
      const img = await ctx.renderAsync();
      return (await img.saveAsync({ compress: 0.8, format: IM.SaveFormat.JPEG })).uri;
    }
    return (await IM.manipulateAsync(uri, [{ resize: { width: 1600 } }], { compress: 0.8, format: IM.SaveFormat.JPEG })).uri;
  } catch {
    return uri; // fall back to the original photo
  }
}

// Firebase ID token when signed in, or "dev:<user>" in dev mode (see src/firebaseConfig.js).
const getToken = getIdToken;

async function request(path, options = {}) {
  const token = await getToken();
  const headers = { Authorization: `Bearer ${token}`, ...(options.headers || {}) };
  let res;
  try {
    res = await fetch(`${serverUrl()}${path}`, { ...options, headers });
  } catch (e) {
    throw new Error(`Cannot reach the server at ${serverUrl()}. Check your internet, or change it in Profile > Server.`);
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === 'string') msg = body.detail;
    } catch {}
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

// File uploads use XMLHttpRequest on purpose: newer Expo versions replaced fetch() with
// a version that rejects React Native's { uri, type, name } file objects in FormData
// ("Unsupported FormDataPart implementation"). XMLHttpRequest still supports them.
function upload(path, form, { onProgress, timeout = 120000 } = {}) {
  return getToken().then(
    (token) =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${serverUrl()}${path}`);
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.timeout = timeout; // AI reading can take a while
        if (onProgress && xhr.upload) xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
        xhr.onload = () => {
          let body = null;
          try { body = JSON.parse(xhr.responseText); } catch {}
          if (xhr.status >= 200 && xhr.status < 300) return resolve(body);
          reject(new Error(body && typeof body.detail === 'string' ? body.detail : `Request failed (${xhr.status})`));
        };
        xhr.onerror = () => reject(new Error(`Cannot reach the server at ${serverUrl()}. Check your internet, or change it in Profile > Server.`));
        xhr.ontimeout = () => reject(new Error('The server took too long to read the file. Try a smaller or clearer picture.'));
        xhr.send(form);
      })
  );
}

const json = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** "?a=1&b=2" from the values that are set. */
const qs = (o) => {
  const parts = Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

export const api = {
  // Comments on a shared family item
  comments: (rid) => request(`/reminders/${rid}/comments`),
  addComment: (rid, text) => request(`/reminders/${rid}/comments`, json('POST', { text })),
  deleteComment: (rid, cid) => request(`/reminders/${rid}/comments/${cid}`, { method: 'DELETE' }),
  // Family chat. `peer` (a member's uid) makes it the private chat with that person.
  chatList: (fid) => request(`/family/${fid}/chats`),
  chatMessages: (fid, after, peer) => request(`/family/${fid}/chat${qs({ after, with: peer })}`),
  chatSend: (fid, text, extra = {}, peer) => request(`/family/${fid}/chat${qs({ with: peer })}`, json('POST', { text, ...extra })),
  chatReact: (fid, id, emoji, peer) => request(`/family/${fid}/chat/${id}/react${qs({ with: peer })}`, json('POST', { emoji })),
  chatRead: (fid, upto, peer) => request(`/family/${fid}/chat/read${qs({ with: peer })}`, json('POST', { upto })),
  chatTyping: (fid, peer) => request(`/family/${fid}/chat/typing${qs({ with: peer })}`, { method: 'POST' }),
  chatState: (fid, peer) => request(`/family/${fid}/chat/state${qs({ with: peer })}`),
  savePushToken: (token) => request('/push/token', json('POST', { token })),
  // Long-press > Add to reminder: a text, photo or PDF message -> reminders to check (saves nothing)
  chatExtract: (fid, id, peer) => request(`/family/${fid}/chat/${id}/extract${qs({ with: peer })}`, { method: 'POST' }),
  chatDelete: (fid, id, peer) => request(`/family/${fid}/chat/${id}${qs({ with: peer })}`, { method: 'DELETE' }),
  /** kind: image | video | voice | file. Photos are shrunk to 1600 px first; documents keep their name. */
  chatSendMedia: async (fid, { uri, kind, mime, name, text = '', duration = 0, replyTo = '' }, onProgress, peer) => {
    const form = new FormData();
    const fileUri = kind === 'image' ? await shrinkForScan(uri) : uri;
    const type = kind === 'image' ? 'image/jpeg' : mime || (kind === 'voice' ? 'audio/aac' : kind === 'file' ? 'application/octet-stream' : 'video/mp4');
    form.append('file', { uri: fileUri, type, name: name || (kind === 'image' ? 'photo.jpg' : kind === 'voice' ? 'voice.aac' : kind === 'file' ? 'file' : 'video.mp4') });
    form.append('kind', kind);
    if (replyTo) form.append('reply_to', replyTo);
    form.append('text', text);
    form.append('duration', String(duration || 0));
    return upload(`/family/${fid}/chat/media${qs({ with: peer })}`, form, { onProgress, timeout: 300000 });
  },
  // Voice note -> { transcript, candidates, warnings }. Nothing is saved.
  // only = 'transcript': just write down what was said (the mic on Ask Remino).
  extractVoice: (uri, only = '') => {
    const form = new FormData();
    form.append('file', { uri, type: 'audio/aac', name: 'voice.aac' });
    return upload(`/extract/voice${qs({ only })}`, form);
  },
  // Online dots in Family. ping: the app is open; away: it went to the background.
  ping: () => request('/presence/ping', { method: 'POST' }),
  away: () => request('/presence/away', { method: 'POST' }),
  familyOnline: (fid) => request(`/presence/family/${fid}`),
  health: () => request('/health'),
  timeline: () => request('/reminders'),
  createReminder: (r) => request('/reminders', json('POST', r)),
  updateReminder: (id, changes) => request(`/reminders/${id}`, json('PATCH', changes)),
  deleteReminder: (id) => request(`/reminders/${id}`, { method: 'DELETE' }),
  radar: () => request('/radar'),
  suggestions: () => request('/radar/suggestions'),
  score: () => request('/score'),
  // Optional WhatsApp number (checked with a one-time code) and WhatsApp reminders
  phoneStart: (phone) => request('/me/phone/start', json('POST', { phone })),
  phoneVerify: (code) => request('/me/phone/verify', json('POST', { code })),
  phoneRemove: () => request('/me/phone', { method: 'DELETE' }),
  waPrefs: (prefs) => request('/me/whatsapp', json('PATCH', prefs)),
  waTest: () => request('/me/whatsapp/test', json('POST', {})),
  subSummary: () => request('/subscriptions/summary'),
  subAction: (id, action) => request(`/subscriptions/${id}/action`, json('POST', { action })),
  demoData: () => request('/dev/demo-data', json('POST', {})),
  ask: (question) => request('/ask', json('POST', { question })),

  // Scanner: step 1 (extract, saves nothing) and step 2 (confirm, saves approved items)
  extract: async (uri, mimeType, name, kind) => {
    const form = new FormData();
    const isPdf = (mimeType || '').includes('pdf') || /\.pdf$/i.test(name || '');
    if (isPdf) form.append('file', { uri, type: mimeType || 'application/pdf', name: name || 'scan.pdf' });
    else form.append('file', { uri: await shrinkForScan(uri), type: 'image/jpeg', name: 'scan.jpg' });
    form.append('kind', kind || 'auto');
    return upload('/extract', form);
  },
  // Groceries / In stock: photo of a shopping list or shop bill -> item names (saves nothing)
  scanItems: async (uri, mimeType, name) => {
    const form = new FormData();
    const isPdf = (mimeType || '').includes('pdf') || /\.pdf$/i.test(name || '');
    if (isPdf) form.append('file', { uri, type: 'application/pdf', name: name || 'list.pdf' });
    else form.append('file', { uri: await shrinkForScan(uri), type: 'image/jpeg', name: 'list.jpg' });
    return upload('/extract/items', form);
  },
  confirm: (items) => request('/extract/confirm', json('POST', { items })),
  // Typed or spoken reminder -> candidates to review (saves nothing)
  extractText: (text) => request('/extract/text', json('POST', { text })),
  // Food label step 1: barcode -> product name (Open Food Facts)
  // Location reminders: search shops and places (OpenStreetMap), and name the spot you are at
  placeSearch: (q, pos) => request(`/places/search?q=${encodeURIComponent(q)}${pos ? `&lat=${pos.lat}&lng=${pos.lng}` : ''}`),
  placeHere: (pos) => request(`/places/reverse?lat=${pos.lat}&lng=${pos.lng}`),
  product: (barcode) => request(`/products/${encodeURIComponent(barcode)}`),

  families: () => request('/family'),
  createFamily: (name) => request('/family', json('POST', { name })),
  addMember: (fid, uid) => request(`/family/${fid}/members`, json('POST', { uid, role: 'member' })),
  familyTasks: (fid) => request(`/family/${fid}/tasks`),
  familyProfiles: (fid) => request(`/family/${fid}/profiles`),
  // Monthly budget (private): limits, spending, alerts and where to cut back
  budget: (month) => request(`/budget${month ? `?month=${month}` : ''}`),
  setBudget: (b) => request('/budget', json('PUT', b)),
  addExpense: (e) => request('/budget/expenses', json('POST', e)),
  deleteExpense: (id) => request(`/budget/expenses/${id}`, { method: 'DELETE' }),
  // Photo or PDF of a bill -> shop, total, date, category (saves nothing)
  scanBill: async (uri, mimeType, name) => {
    const form = new FormData();
    const isPdf = (mimeType || '').includes('pdf') || /\.pdf$/i.test(name || '');
    if (isPdf) form.append('file', { uri, type: 'application/pdf', name: name || 'bill.pdf' });
    else form.append('file', { uri: await shrinkForScan(uri), type: 'image/jpeg', name: 'bill.jpg' });
    return upload('/budget/scan', form);
  },

  // Profile: name + photo (seen by family)
  me: () => request('/me'),
  updateMe: (changes) => request('/me', json('PATCH', changes)),
  deleteAccount: () => request('/me', { method: 'DELETE' }),
  // Routine check-in: "Did you go to Gym?" Yes adds to the streak, No resets it.
  checkin: (routineId, date, done) => request('/me/checkin', json('POST', { routine_id: routineId, date, done })),
};
