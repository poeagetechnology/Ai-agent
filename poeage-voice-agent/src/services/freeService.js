import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  limit,
  query,
} from 'firebase/firestore';
import { appSettings, getFirebase } from '../config/firebase.js';
import { dayKey } from '../lib/format.js';

/**
 * Persistence for the free engine. Conversations, messages and usage are written by the browser
 * (security rules restrict this to the signed-in owner's own `engine: 'free'` conversations).
 */
const conversations = () => collection(getFirebase().db, 'conversations');

export async function createFreeConversation({ uid, email, agent, mode, language }) {
  const ref = doc(conversations());
  await setDoc(ref, {
    ownerId: uid,
    ownerEmail: email ?? null,
    agentId: agent.id,
    agentName: agent.name,
    mode,
    engine: 'free',
    language: language || agent.language || 'auto',
    voice: 'browser',
    model: 'gemini',
    title: mode === 'voice' ? 'Voice conversation' : 'New chat',
    status: mode === 'voice' ? 'active' : 'open',
    startedAt: serverTimestamp(),
    endedAt: null,
    durationSeconds: 0,
    messageCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    lastMessagePreview: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await recordFreeUsage(uid, { conversations: 1, ...(mode === 'voice' ? { voiceSessions: 1 } : {}) });
  return ref.id;
}

/** Saves one message and bumps the conversation counters/preview. */
export async function addFreeMessage(conversationId, uid, { role, text, seq, source }, { title, tokens = 0 } = {}) {
  const messageRef = doc(collection(getFirebase().db, 'conversations', conversationId, 'messages'));
  await setDoc(messageRef, { role, text: text.slice(0, 8000), source, seq, ownerId: uid, createdAt: serverTimestamp() });

  const patch = {
    messageCount: increment(1),
    lastMessagePreview: text.replace(/\s+/g, ' ').slice(0, 140),
    updatedAt: serverTimestamp(),
  };
  if (title) patch.title = title.slice(0, 120);
  if (tokens) patch[role === 'user' ? 'inputTokens' : 'outputTokens'] = increment(tokens);
  await updateDoc(doc(conversations(), conversationId), patch);
  return messageRef.id;
}

export function finalizeFreeConversation(conversationId, { durationSeconds }) {
  return updateDoc(doc(conversations(), conversationId), {
    status: 'ended',
    endedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    durationSeconds: Math.min(86400, Math.max(0, Math.round(durationSeconds))),
  });
}

export async function deleteFreeConversation(conversationId) {
  const { db } = getFirebase();
  for (;;) {
    const snap = await getDocs(query(collection(db, 'conversations', conversationId, 'messages'), limit(400)));
    if (snap.empty) break;
    const batch = writeBatch(db);
    snap.docs.forEach((item) => batch.delete(item.ref));
    await batch.commit();
  }
  await deleteDoc(doc(conversations(), conversationId));
}

const COUNTERS = ['voiceSeconds', 'voiceSessions', 'textMessages', 'inputTokens', 'outputTokens', 'conversations'];

export function recordFreeUsage(uid, deltas) {
  const date = dayKey(new Date(), appSettings.usageTimeZone);
  const counters = {};
  for (const field of COUNTERS) {
    if (deltas[field]) counters[field] = increment(Math.round(deltas[field]));
  }
  return setDoc(
    doc(getFirebase().db, 'freeUsageDaily', `${uid}_${date}`),
    { uid, date, updatedAt: serverTimestamp(), ...counters },
    { merge: true },
  );
}
