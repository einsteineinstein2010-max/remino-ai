import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEV_USER } from './config';
import { FIREBASE_API_KEY } from './firebaseConfig';

/**
 * Email/password sign-in using Firebase Authentication's REST API.
 * (No Firebase SDK needed, which avoids bundler problems in Expo.)
 * The backend verifies the resulting ID token on every request.
 *
 * With no API key set, the app stays in dev mode and uses "dev:<DEV_USER>" tokens.
 */
export const authEnabled = !!FIREBASE_API_KEY;

const STORE_KEY = 'remino.session';
const SIGN_IN = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`;
const SIGN_UP = `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_API_KEY}`;
const REFRESH = `https://securetoken.googleapis.com/v1/token?key=${FIREBASE_API_KEY}`;
const RESET = `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${FIREBASE_API_KEY}`;

let session = null; // { idToken, refreshToken, expiresAt, uid, email }
let remember = true; // "Remember me": keep the session after the app closes
let onSessionLost = null;

function friendly(code) {
  if (code.startsWith('WEAK_PASSWORD')) return 'Password must be at least 6 characters.';
  if (code === 'EMAIL_EXISTS') return 'This email already has an account. Use Sign in.';
  if (['INVALID_LOGIN_CREDENTIALS', 'INVALID_PASSWORD', 'EMAIL_NOT_FOUND'].includes(code)) return 'Wrong email or password.';
  if (code === 'INVALID_EMAIL') return 'That email address is not valid.';
  if (code === 'OPERATION_NOT_ALLOWED') return 'Email/Password sign-in is not switched on in Firebase yet.';
  if (code.startsWith('TOO_MANY_ATTEMPTS')) return 'Too many attempts. Wait a few minutes and try again.';
  if (code.includes('API key')) return 'The Firebase API key in src/firebaseConfig.js is wrong.';
  return `Sign-in failed${code ? ` (${code})` : ''}.`;
}

async function post(url, body, asForm = false) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': asForm ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: asForm ? new URLSearchParams(body).toString() : JSON.stringify(body),
    });
  } catch {
    throw new Error('No internet connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendly((data.error && data.error.message) || ''));
  return data;
}

function toSession(d, previousEmail) {
  const seconds = parseInt(d.expiresIn || d.expires_in || '3600', 10);
  return {
    idToken: d.idToken || d.id_token,
    refreshToken: d.refreshToken || d.refresh_token,
    expiresAt: Date.now() + (seconds - 60) * 1000, // refresh one minute early
    uid: d.localId || d.user_id,
    email: d.email || previousEmail || '',
  };
}

async function save() {
  try {
    if (session && remember) await AsyncStorage.setItem(STORE_KEY, JSON.stringify(session));
    else await AsyncStorage.removeItem(STORE_KEY);
  } catch {}
}

/** Token for the backend. Refreshes it automatically when it is about to expire. */
export async function getIdToken() {
  if (!authEnabled) return `dev:${DEV_USER}`;
  if (!session) throw new Error('Please sign in.');
  if (Date.now() >= session.expiresAt) {
    try {
      const d = await post(REFRESH, { grant_type: 'refresh_token', refresh_token: session.refreshToken }, true);
      session = toSession(d, session.email);
      await save();
    } catch (e) {
      session = null;
      await save();
      if (onSessionLost) onSessionLost();
      throw new Error('Your session expired. Please sign in again.');
    }
  }
  return session.idToken;
}

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(authEnabled ? null : { uid: DEV_USER, email: 'dev mode' });
  const [ready, setReady] = useState(!authEnabled);

  useEffect(() => {
    onSessionLost = () => setUser(null);
    if (!authEnabled) return undefined;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORE_KEY);
        if (raw) {
          session = JSON.parse(raw);
          setUser({ uid: session.uid, email: session.email });
        }
      } catch {}
      setReady(true);
    })();
    return () => { onSessionLost = null; };
  }, []);

  const finish = async (data, keep = true) => {
    remember = keep;
    session = toSession(data);
    if (!keep) { try { await AsyncStorage.removeItem(STORE_KEY); } catch {} }
    await save();
    setUser({ uid: session.uid, email: session.email });
  };

  const value = {
    user,
    ready,
    signIn: async (email, password, keep = true) => finish(await post(SIGN_IN, { email: email.trim(), password, returnSecureToken: true }), keep),
    signUp: async (email, password, keep = true) => finish(await post(SIGN_UP, { email: email.trim(), password, returnSecureToken: true }), keep),
    /** Firebase emails a link to choose a new password. */
    resetPassword: async (email) => { await post(RESET, { requestType: 'PASSWORD_RESET', email: email.trim() }); },
    signOut: async () => { session = null; await save(); setUser(null); },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
