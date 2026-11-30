import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';

let env;

const validAgent = (ownerId, overrides = {}) => ({
  name: 'Test Agent',
  description: 'desc',
  instructions: 'Be helpful.',
  personality: 'calm',
  greeting: '',
  voice: 'marin',
  language: 'auto',
  accent: 'blue',
  enabled: true,
  ownerId,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...overrides,
});

const message = (ownerId, overrides = {}) => ({
  role: 'user',
  text: 'hello',
  source: 'voice',
  seq: 1,
  ownerId,
  createdAt: serverTimestamp(),
  ...overrides,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-poeage',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
    storage: { rules: readFileSync('storage.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/alice'), { uid: 'alice', displayName: 'Alice', email: 'a@x.com', role: 'user', photoURL: null, preferences: {}, disabled: false });
    await setDoc(doc(db, 'users/bob'), { uid: 'bob', displayName: 'Bob', email: 'b@x.com', role: 'user', photoURL: null, preferences: {}, disabled: false });
    await setDoc(doc(db, 'agents/system1'), { ...validAgent(null), createdAt: new Date(), updatedAt: new Date() });
    await setDoc(doc(db, 'agents/bobs'), { ...validAgent('bob'), createdAt: new Date(), updatedAt: new Date() });
    await setDoc(doc(db, 'conversations/c1'), { ownerId: 'alice', mode: 'voice', status: 'active', title: 'Voice conversation', durationSeconds: 0, agentId: 'system1' });
    await setDoc(doc(db, 'conversations/c2'), { ownerId: 'alice', mode: 'voice', status: 'ended', title: 'Old', durationSeconds: 30, agentId: 'system1' });
    await setDoc(doc(db, 'conversations/c3'), { ownerId: 'alice', mode: 'text', status: 'open', title: 'Chat', durationSeconds: 0, agentId: 'system1' });
    await setDoc(doc(db, 'conversations/c1/messages/m1'), message('alice', { createdAt: new Date() }));
    await setDoc(doc(db, 'usageDaily/alice_2026-01-01'), { uid: 'alice', date: '2026-01-01', voiceSeconds: 60 });
    await setDoc(doc(db, 'statsDaily/2026-01-01'), { date: '2026-01-01', voiceSeconds: 60 });
    await setDoc(doc(db, 'admins/carol'), { createdAt: new Date() });
    await setDoc(doc(db, 'conversations/f1'), { ownerId: 'alice', engine: 'free', mode: 'text', status: 'open', title: 'Free chat', durationSeconds: 0, messageCount: 0, inputTokens: 0, outputTokens: 0, agentId: 'poeage-assistant' });
    await setDoc(doc(db, 'conversations/f1/messages/m1'), message('alice', { source: 'text', createdAt: new Date() }));
  });
});

const alice = () => env.authenticatedContext('alice').firestore();
const bob = () => env.authenticatedContext('bob').firestore();
const admin = () => env.authenticatedContext('root', { admin: true }).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const carol = () => env.authenticatedContext('carol').firestore();

const freeConversation = (ownerId, overrides = {}) => ({
  ownerId,
  ownerEmail: 'a@x.com',
  agentId: 'poeage-assistant',
  agentName: 'Poeage Assistant',
  mode: 'voice',
  engine: 'free',
  language: 'en',
  voice: 'browser',
  model: 'gemini',
  title: 'Voice conversation',
  status: 'active',
  startedAt: serverTimestamp(),
  endedAt: null,
  durationSeconds: 0,
  messageCount: 0,
  inputTokens: 0,
  outputTokens: 0,
  lastMessagePreview: '',
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...overrides,
});

const profile = (uid, overrides = {}) => ({
  uid,
  email: `${uid}@x.com`,
  emailVerified: false,
  displayName: uid,
  photoURL: null,
  role: 'user',
  disabled: false,
  provider: 'password',
  preferences: { language: 'default' },
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  lastLoginAt: serverTimestamp(),
  ...overrides,
});

describe('users', () => {
  it('lets users read only their own profile (admins read all)', async () => {
    await assertSucceeds(getDoc(doc(alice(), 'users/alice')));
    await assertFails(getDoc(doc(alice(), 'users/bob')));
    await assertSucceeds(getDoc(doc(admin(), 'users/bob')));
    await assertFails(getDoc(doc(anon(), 'users/alice')));
  });

  it('allows safe profile edits but blocks role escalation and profile creation', async () => {
    await assertSucceeds(
      updateDoc(doc(alice(), 'users/alice'), { displayName: 'Alice R', photoURL: null, preferences: { language: 'ta' }, updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(doc(alice(), 'users/alice'), { role: 'admin', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), 'users/alice'), { disabled: true, displayName: 'x', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(env.authenticatedContext('eve').firestore(), 'users/eve'), { uid: 'eve', role: 'admin' }));
    await assertFails(updateDoc(doc(alice(), 'users/bob'), { displayName: 'Hacked', updatedAt: serverTimestamp() }));
  });
});

describe('agents', () => {
  it('shows system agents to everyone signed in and private agents only to the owner', async () => {
    await assertSucceeds(getDoc(doc(alice(), 'agents/system1')));
    await assertFails(getDoc(doc(alice(), 'agents/bobs')));
    await assertSucceeds(getDocs(query(collection(alice(), 'agents'), where('ownerId', '==', null))));
    await assertSucceeds(getDocs(query(collection(alice(), 'agents'), where('ownerId', '==', 'alice'))));
    await assertFails(getDocs(collection(alice(), 'agents')));
    await assertFails(getDoc(doc(anon(), 'agents/system1')));
  });

  it('lets users manage only their own valid agents', async () => {
    await assertSucceeds(addDoc(collection(alice(), 'agents'), validAgent('alice')));
    await assertFails(addDoc(collection(alice(), 'agents'), validAgent(null)));
    await assertFails(addDoc(collection(alice(), 'agents'), validAgent('bob')));
    await assertFails(addDoc(collection(alice(), 'agents'), validAgent('alice', { voice: 'unknown' })));
    await assertFails(addDoc(collection(alice(), 'agents'), validAgent('alice', { instructions: 'x'.repeat(4001) })));
    await assertFails(addDoc(collection(alice(), 'agents'), validAgent('alice', { extra: 'field' })));
    await assertFails(updateDoc(doc(alice(), 'agents/bobs'), { name: 'Stolen', updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(alice(), 'agents/system1')));
  });

  it('lets admins manage system agents but never reassign ownership', async () => {
    await assertSucceeds(addDoc(collection(admin(), 'agents'), validAgent(null)));
    await assertSucceeds(updateDoc(doc(admin(), 'agents/system1'), { name: 'Renamed', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(admin(), 'agents/system1'), { ownerId: 'alice', updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(doc(admin(), 'agents/system1')));
  });
});

describe('conversations and messages', () => {
  it('isolates conversations per user', async () => {
    await assertSucceeds(getDoc(doc(alice(), 'conversations/c1')));
    await assertFails(getDoc(doc(bob(), 'conversations/c1')));
    await assertSucceeds(getDoc(doc(admin(), 'conversations/c1')));
    await assertSucceeds(getDocs(query(collection(alice(), 'conversations'), where('ownerId', '==', 'alice'))));
    await assertFails(getDocs(query(collection(bob(), 'conversations'), where('ownerId', '==', 'alice'))));
  });

  it('only functions may create, finalise or delete conversations', async () => {
    await assertFails(setDoc(doc(alice(), 'conversations/new'), { ownerId: 'alice', mode: 'voice', status: 'active' }));
    await assertFails(updateDoc(doc(alice(), 'conversations/c1'), { durationSeconds: 999 }));
    await assertFails(updateDoc(doc(alice(), 'conversations/c1'), { status: 'ended' }));
    await assertFails(deleteDoc(doc(alice(), 'conversations/c1')));
    await assertSucceeds(updateDoc(doc(alice(), 'conversations/c1'), { title: 'Renamed' }));
    await assertFails(updateDoc(doc(bob(), 'conversations/c1'), { title: 'Hijack' }));
  });

  it('lets the owner read messages and write voice transcripts only while the session is active', async () => {
    await assertSucceeds(getDocs(query(collection(alice(), 'conversations/c1/messages'))));
    await assertFails(getDocs(query(collection(bob(), 'conversations/c1/messages'))));
    await assertSucceeds(getDocs(query(collection(admin(), 'conversations/c1/messages'))));

    await assertSucceeds(addDoc(collection(alice(), 'conversations/c1/messages'), message('alice', { seq: 2 })));
    await assertFails(addDoc(collection(bob(), 'conversations/c1/messages'), message('bob')));
    await assertFails(addDoc(collection(alice(), 'conversations/c2/messages'), message('alice')));
    await assertFails(addDoc(collection(alice(), 'conversations/c3/messages'), message('alice')));
    await assertFails(addDoc(collection(alice(), 'conversations/c1/messages'), message('alice', { role: 'system' })));
    await assertFails(addDoc(collection(alice(), 'conversations/c1/messages'), message('alice', { text: 'x'.repeat(8001) })));
    await assertFails(addDoc(collection(alice(), 'conversations/c1/messages'), message('bob')));
    await assertFails(updateDoc(doc(alice(), 'conversations/c1/messages/m1'), { text: 'edited' }));
    await assertFails(deleteDoc(doc(alice(), 'conversations/c1/messages/m1')));
  });
});

describe('usage and admin data', () => {
  it('keeps usage read-only and private', async () => {
    await assertSucceeds(getDoc(doc(alice(), 'usageDaily/alice_2026-01-01')));
    await assertFails(getDoc(doc(bob(), 'usageDaily/alice_2026-01-01')));
    await assertSucceeds(getDoc(doc(admin(), 'usageDaily/alice_2026-01-01')));
    await assertFails(updateDoc(doc(alice(), 'usageDaily/alice_2026-01-01'), { voiceSeconds: 0 }));
    await assertFails(setDoc(doc(alice(), 'usageDaily/alice_2026-01-02'), { uid: 'alice', voiceSeconds: 0 }));
  });

  it('exposes platform statistics and audit logs to admins only', async () => {
    await assertSucceeds(getDoc(doc(admin(), 'statsDaily/2026-01-01')));
    await assertFails(getDoc(doc(alice(), 'statsDaily/2026-01-01')));
    await assertFails(getDoc(doc(alice(), 'stats/global')));
    await assertFails(getDocs(collection(alice(), 'auditLogs')));
    await assertFails(setDoc(doc(admin(), 'auditLogs/x'), { action: 'forged' }));
  });
});

describe('free mode (Spark plan, no Cloud Functions)', () => {
  it('lets users create only their own non-privileged profile', async () => {
    const eve = env.authenticatedContext('eve').firestore();
    await assertSucceeds(setDoc(doc(eve, 'users/eve'), profile('eve')));
    await assertFails(setDoc(doc(eve, 'users/eve2'), profile('eve2')));
    const mallory = env.authenticatedContext('mallory').firestore();
    await assertFails(setDoc(doc(mallory, 'users/mallory'), profile('mallory', { role: 'admin' })));
    await assertFails(setDoc(doc(mallory, 'users/mallory'), profile('mallory', { disabled: true })));
    await assertFails(setDoc(doc(mallory, 'users/mallory'), profile('mallory', { extra: 1 })));
    await assertSucceeds(updateDoc(doc(alice(), 'users/alice'), { lastLoginAt: serverTimestamp(), displayName: 'Alice', preferences: {}, updatedAt: serverTimestamp() }));
  });

  it('lets users create and finalise their own free conversations', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'conversations/new1'), freeConversation('alice')));
    await assertFails(setDoc(doc(alice(), 'conversations/new2'), freeConversation('bob')));
    await assertFails(setDoc(doc(alice(), 'conversations/new3'), freeConversation('alice', { engine: 'openai' })));
    await assertFails(setDoc(doc(alice(), 'conversations/new4'), freeConversation('alice', { durationSeconds: 500 })));

    await assertSucceeds(
      updateDoc(doc(alice(), 'conversations/new1'), { status: 'ended', durationSeconds: 120, messageCount: 4, lastMessagePreview: 'bye', endedAt: serverTimestamp(), updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(doc(alice(), 'conversations/new1'), { durationSeconds: 999999 }));
    await assertFails(updateDoc(doc(alice(), 'conversations/new1'), { ownerId: 'bob' }));
    await assertFails(updateDoc(doc(bob(), 'conversations/new1'), { messageCount: 1 }));
  });

  it('never lets users edit or delete server-controlled OpenAI conversations', async () => {
    await assertFails(updateDoc(doc(alice(), 'conversations/c2'), { durationSeconds: 1 }));
    await assertFails(deleteDoc(doc(alice(), 'conversations/c2')));
  });

  it('lets the owner write and delete messages of free conversations', async () => {
    const messages = collection(alice(), 'conversations/f1/messages');
    await assertSucceeds(addDoc(messages, message('alice', { source: 'text', seq: 5 })));
    await assertSucceeds(addDoc(messages, message('alice', { source: 'voice', role: 'assistant', seq: 6 })));
    await assertFails(addDoc(collection(bob(), 'conversations/f1/messages'), message('bob', { source: 'text' })));
    await assertSucceeds(deleteDoc(doc(alice(), 'conversations/f1/messages/m1')));
    await assertFails(deleteDoc(doc(alice(), 'conversations/c1/messages/m1')));
    await assertSucceeds(deleteDoc(doc(alice(), 'conversations/f1')));
  });

  it('keeps free usage private, bounded and separate from quota data', async () => {
    const day = '2026-01-05';
    const usage = (uid) => ({ uid, date: day, voiceSeconds: 30, updatedAt: serverTimestamp() });
    await assertSucceeds(setDoc(doc(alice(), `freeUsageDaily/alice_${day}`), usage('alice')));
    await assertFails(setDoc(doc(alice(), `freeUsageDaily/bob_${day}`), usage('bob')));
    await assertFails(setDoc(doc(alice(), 'freeUsageDaily/random-id'), usage('alice')));
    await assertFails(setDoc(doc(alice(), `freeUsageDaily/alice_${day}`), { ...usage('alice'), voiceSeconds: 10 ** 9 }));
    await assertSucceeds(getDoc(doc(alice(), `freeUsageDaily/alice_${day}`)));
    await assertFails(getDoc(doc(bob(), `freeUsageDaily/alice_${day}`)));
    await assertSucceeds(getDoc(doc(admin(), `freeUsageDaily/alice_${day}`)));
    await assertFails(setDoc(doc(alice(), 'usageDaily/alice_2026-01-09'), { uid: 'alice', voiceSeconds: 0 }));
  });

  it('supports admins listed in /admins without custom claims', async () => {
    await assertSucceeds(getDoc(doc(carol(), 'users/bob')));
    await assertSucceeds(getDocs(query(collection(carol(), 'conversations'))));
    await assertFails(getDoc(doc(bob(), 'users/alice')));

    await assertSucceeds(setDoc(doc(carol(), 'admins/dave'), { createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(bob(), 'admins/bob'), { createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(carol(), 'admins/carol'), { createdAt: serverTimestamp() }));
  });

  it('lets admins disable users and write audit entries but not forge actors', async () => {
    await assertSucceeds(updateDoc(doc(carol(), 'users/bob'), { disabled: true, role: 'user', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(carol(), 'users/bob'), { displayName: 'x', updatedAt: serverTimestamp() }));
    await assertSucceeds(addDoc(collection(carol(), 'auditLogs'), { actorUid: 'carol', action: 'disable_user', targetUid: 'bob', details: {}, createdAt: serverTimestamp() }));
    await assertFails(addDoc(collection(carol(), 'auditLogs'), { actorUid: 'someone-else', action: 'x', targetUid: 'bob', details: {}, createdAt: serverTimestamp() }));
    await assertFails(addDoc(collection(bob(), 'auditLogs'), { actorUid: 'bob', action: 'x', targetUid: 'bob', details: {}, createdAt: serverTimestamp() }));
  });

  it('blocks disabled users from creating free conversations', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users/bob'), { uid: 'bob', displayName: 'Bob', role: 'user', disabled: true, preferences: {}, photoURL: null });
    });
    await assertFails(setDoc(doc(bob(), 'conversations/blocked'), freeConversation('bob')));
  });
});

describe('storage avatars', () => {
  const png = new Uint8Array([137, 80, 78, 71]);

  it('allows owners to upload small images only', async () => {
    const storage = env.authenticatedContext('alice').storage();
    await assertSucceeds(uploadBytes(ref(storage, 'avatars/alice/p.png'), png, { contentType: 'image/png' }));
    await assertFails(uploadBytes(ref(storage, 'avatars/bob/p.png'), png, { contentType: 'image/png' }));
    await assertFails(uploadBytes(ref(storage, 'avatars/alice/p.html'), png, { contentType: 'text/html' }));
    await assertFails(uploadBytes(ref(storage, 'avatars/alice/big.png'), new Uint8Array(2 * 1024 * 1024 + 1), { contentType: 'image/png' }));
    await assertFails(uploadBytes(ref(storage, 'other/alice/p.png'), png, { contentType: 'image/png' }));
  });

  it('rejects unauthenticated uploads', async () => {
    const storage = env.unauthenticatedContext().storage();
    await assertFails(uploadBytes(ref(storage, 'avatars/alice/p.png'), png, { contentType: 'image/png' }));
  });
});
