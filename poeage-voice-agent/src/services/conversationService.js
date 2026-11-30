import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getFirebase } from '../config/firebase.js';

const conversations = () => collection(getFirebase().db, 'conversations');
const call = (name, data) => httpsCallable(getFirebase().functions, name)(data).then((result) => result.data);

const mapDocs = (snap) => snap.docs.map((item) => ({ id: item.id, ...item.data() }));

export function subscribeConversations(uid, onData, onError, max = 100) {
  return onSnapshot(
    query(conversations(), where('ownerId', '==', uid), orderBy('updatedAt', 'desc'), limit(max)),
    (snap) => onData(mapDocs(snap)),
    onError,
  );
}

/** Admin only (enforced by security rules). */
export function subscribeAllConversations(onData, onError, max = 100) {
  return onSnapshot(query(conversations(), orderBy('updatedAt', 'desc'), limit(max)), (snap) => onData(mapDocs(snap)), onError);
}

export function subscribeConversation(conversationId, onData, onError) {
  return onSnapshot(
    doc(conversations(), conversationId),
    (snap) => onData(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    onError,
  );
}

export async function getConversation(conversationId) {
  const snap = await getDoc(doc(conversations(), conversationId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export function subscribeMessages(conversationId, onData, onError) {
  return onSnapshot(
    query(collection(conversations(), conversationId, 'messages'), orderBy('seq', 'asc'), limit(1000)),
    (snap) => onData(mapDocs(snap)),
    onError,
  );
}

export async function getMessages(conversationId) {
  const snap = await getDocs(query(collection(conversations(), conversationId, 'messages'), orderBy('seq', 'asc'), limit(1000)));
  return mapDocs(snap);
}

/** Voice transcripts are written by the browser while the session is active (rules enforce ownership). */
export function addVoiceMessage(conversationId, ownerId, { role, text, seq }) {
  return addDoc(collection(conversations(), conversationId, 'messages'), {
    role,
    text: text.slice(0, 8000),
    source: 'voice',
    seq,
    ownerId,
    createdAt: serverTimestamp(),
  });
}

export function renameConversation(conversationId, title) {
  return updateDoc(doc(conversations(), conversationId), { title: title.trim().slice(0, 120) });
}

export const deleteConversation = (conversationId) => call('deleteConversation', { conversationId });

export const sendTextMessage = ({ conversationId, agentId, text, language }) =>
  call('sendTextMessage', { conversationId, agentId, text, language });
