import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError } from 'firebase-functions/https';
import { LANGUAGES } from './config.js';

if (getApps().length === 0) initializeApp();

export const db = getFirestore();
export const auth = getAuth();
export const bucket = () => getStorage().bucket();
export { FieldValue, Timestamp };

export function requireAuth(request) {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Please sign in to continue.');
  }
  return request.auth;
}

export function requireAdmin(request) {
  const authData = requireAuth(request);
  if (authData.token?.admin !== true) {
    throw new HttpsError('permission-denied', 'Administrator access is required.');
  }
  return authData;
}

export function requireString(value, name, { min = 1, max = 200 } = {}) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max) {
    throw new HttpsError('invalid-argument', `"${name}" must be a string between ${min} and ${max} characters.`);
  }
  return value.trim();
}

export function optionalLanguage(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (!LANGUAGES.includes(value)) {
    throw new HttpsError('invalid-argument', 'Unsupported language.');
  }
  return value;
}

/** Loads the profile and rejects disabled accounts (ID tokens stay valid for up to an hour). */
export async function requireActiveUser(authData) {
  const snap = await db.doc(`users/${authData.uid}`).get();
  if (!snap.exists) {
    throw new HttpsError('failed-precondition', 'Your profile is not ready yet. Please refresh and try again.');
  }
  const user = snap.data();
  if (user.disabled === true) {
    throw new HttpsError('permission-denied', 'This account has been disabled.');
  }
  return user;
}

/** Returns an agent the user may use: an enabled system agent or one of their own. */
export async function loadAccessibleAgent(agentId, uid) {
  const snap = await db.doc(`agents/${agentId}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'That agent no longer exists.');
  const agent = snap.data();
  const isSystem = agent.ownerId === null || agent.ownerId === undefined;
  if (!isSystem && agent.ownerId !== uid) {
    throw new HttpsError('permission-denied', 'You cannot use this agent.');
  }
  if (agent.enabled === false) {
    throw new HttpsError('failed-precondition', 'This agent is currently disabled.');
  }
  return { id: snap.id, ...agent };
}

export async function loadOwnedConversation(conversationId, uid) {
  const ref = db.doc(`conversations/${conversationId}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerId !== uid) {
    throw new HttpsError('not-found', 'Conversation not found.');
  }
  return { ref, data: snap.data() };
}

export async function loadRecentMessages(conversationRef, limit) {
  const snap = await conversationRef.collection('messages').orderBy('seq', 'desc').limit(limit).get();
  return snap.docs
    .map((doc) => doc.data())
    .reverse()
    .map((message) => ({ role: message.role, text: message.text }));
}
