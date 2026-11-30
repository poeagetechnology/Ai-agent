import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getFirebase } from '../config/firebase.js';

const agentsCollection = () => collection(getFirebase().db, 'agents');

/**
 * Streams every agent the user can see: system agents (ownerId == null) plus their own.
 * Two queries are required because security rules evaluate each query independently.
 */
export function subscribeAgents(uid, onData, onError) {
  let system = [];
  let own = [];
  const emit = () => onData([...system, ...own].sort((a, b) => a.name.localeCompare(b.name)));
  const map = (snap) => snap.docs.map((item) => ({ id: item.id, ...item.data() }));

  const unsubSystem = onSnapshot(
    query(agentsCollection(), where('ownerId', '==', null)),
    (snap) => {
      system = map(snap);
      emit();
    },
    onError,
  );
  const unsubOwn = onSnapshot(
    query(agentsCollection(), where('ownerId', '==', uid)),
    (snap) => {
      own = map(snap);
      emit();
    },
    onError,
  );
  return () => {
    unsubSystem();
    unsubOwn();
  };
}

function toPayload(values) {
  return {
    name: values.name.trim(),
    description: values.description.trim(),
    instructions: values.instructions.trim(),
    personality: values.personality.trim(),
    greeting: values.greeting.trim(),
    voice: values.voice,
    language: values.language,
    accent: values.accent,
    enabled: Boolean(values.enabled),
  };
}

/** ownerId is the user's uid for personal agents, or null for system agents (admin only). */
export function createAgent(ownerId, values) {
  return addDoc(agentsCollection(), {
    ...toPayload(values),
    ownerId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export function updateAgent(agentId, values) {
  return updateDoc(doc(agentsCollection(), agentId), { ...toPayload(values), updatedAt: serverTimestamp() });
}

export function setAgentEnabled(agentId, enabled) {
  return updateDoc(doc(agentsCollection(), agentId), { enabled, updatedAt: serverTimestamp() });
}

export function deleteAgent(agentId) {
  return deleteDoc(doc(agentsCollection(), agentId));
}

export const emptyAgent = () => ({
  name: '',
  description: '',
  instructions: '',
  personality: '',
  greeting: '',
  voice: 'marin',
  language: 'auto',
  accent: 'blue',
  enabled: true,
});
