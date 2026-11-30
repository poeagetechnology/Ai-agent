import http from 'node:http';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { addDoc, collection, doc, getDoc, getDocs, serverTimestamp, setDoc } from 'firebase/firestore';

const PROJECT = 'demo-poeage';
const AUTH = 'http://127.0.0.1:9099';
const FUNCTIONS = `http://127.0.0.1:5001/${PROJECT}/us-central1`;
const FAKE_PORT = 8787;

let fakeServer;
let env;
const openAiRequests = [];

function startFakeOpenAi() {
  return new Promise((resolve) => {
    fakeServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const parsed = body ? JSON.parse(body) : {};
        openAiRequests.push({ url: req.url, headers: req.headers, body: parsed });
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/v1/realtime/client_secrets') {
          res.end(JSON.stringify({ value: 'ek_test_secret', expires_at: Math.floor(Date.now() / 1000) + 120, session: parsed.session }));
        } else if (req.url === '/v1/chat/completions') {
          res.end(JSON.stringify({ choices: [{ message: { content: 'Fake reply' } }], usage: { prompt_tokens: 12, completion_tokens: 4 } }));
        } else {
          res.statusCode = 404;
          res.end('{}');
        }
      });
    });
    fakeServer.listen(FAKE_PORT, '127.0.0.1', resolve);
  });
}

async function signUp(email, password = 'password-123') {
  const response = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, displayName: email.split('@')[0], returnSecureToken: true }),
  });
  const data = await response.json();
  return { uid: data.localId, token: data.idToken, email, password };
}

async function verifyEmail(uid) {
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: uid, emailVerified: true }),
  });
}

async function refreshToken(user) {
  const response = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: user.password, returnSecureToken: true }),
  });
  user.token = (await response.json()).idToken;
}

async function call(name, data = {}, user) {
  const response = await fetch(`${FUNCTIONS}/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${user.token}` } : {}) },
    body: JSON.stringify({ data }),
  });
  const json = await response.json();
  return { status: response.status, result: json.result, error: json.error };
}

async function withAdminDb(fn) {
  let out;
  await env.withSecurityRulesDisabled(async (context) => {
    out = await fn(context.firestore());
  });
  return out;
}

async function readAsAdmin(path) {
  return withAdminDb(async (db) => {
    const snap = await getDoc(doc(db, path));
    return snap.exists() ? snap.data() : null;
  });
}

const countDocs = (path) => withAdminDb(async (db) => (await getDocs(collection(db, path))).size);

let alice;
let bob;
let root;
let conversationId;

beforeAll(async () => {
  await startFakeOpenAi();
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
  const stamp = Date.now();
  alice = await signUp(`alice${stamp}@example.test`);
  bob = await signUp(`bob${stamp}@example.test`);
  root = await signUp('admin@poeage.test');
  await verifyEmail(root.uid);
});

afterAll(async () => {
  await env?.cleanup();
  await new Promise((resolve) => fakeServer?.close(resolve));
});

describe('profile bootstrap', () => {
  it('rejects unauthenticated callers', async () => {
    const { status, error } = await call('createRealtimeSession', { agentId: 'poeage-assistant' });
    expect(status).toBe(401);
    expect(error.status).toBe('UNAUTHENTICATED');
  });

  it('creates the profile, seeds system agents and is idempotent', async () => {
    const first = await call('initializeUser', {}, alice);
    expect(first.result).toMatchObject({ role: 'user', created: true });
    const second = await call('initializeUser', {}, alice);
    expect(second.result).toMatchObject({ role: 'user', created: false });

    const profile = await readAsAdmin(`users/${alice.uid}`);
    expect(profile).toMatchObject({ email: alice.email, role: 'user', disabled: false });

    const agents = await countDocs('agents');
    expect(agents).toBe(4);
    await call('initializeUser', {}, bob);
  });

  it('promotes only verified configured admin emails', async () => {
    const result = await call('initializeUser', {}, root);
    expect(result.result).toMatchObject({ role: 'admin', refreshToken: true });
    await refreshToken(root);
    expect(JSON.parse(Buffer.from(root.token.split('.')[1], 'base64url').toString()).admin).toBe(true);
  });
});

describe('voice sessions', () => {
  it('issues an ephemeral secret server-side without exposing the API key', async () => {
    const { result, error } = await call('createRealtimeSession', { agentId: 'poeage-assistant', language: 'ta' }, alice);
    expect(error).toBeUndefined();
    expect(result.clientSecret).toBe('ek_test_secret');
    expect(JSON.stringify(result)).not.toContain('sk-test-key');
    expect(result).toMatchObject({ resumed: false, agent: { id: 'poeage-assistant', voice: 'marin' } });
    expect(result.maxSessionSeconds).toBeLessThanOrEqual(900);
    conversationId = result.conversationId;

    const upstream = openAiRequests.find((r) => r.url === '/v1/realtime/client_secrets');
    expect(upstream.headers.authorization).toBe('Bearer sk-test-key-not-real');
    expect(upstream.headers['openai-safety-identifier']).toMatch(/^[0-9a-f]{64}$/);
    expect(upstream.body.session).toMatchObject({ type: 'realtime', model: 'gpt-realtime-2', audio: { output: { voice: 'marin' } } });
    expect(upstream.body.session.instructions).toContain('Poeage Assistant');
    expect(upstream.body.session.instructions).toContain('தமிழ்');

    const conversation = await readAsAdmin(`conversations/${conversationId}`);
    expect(conversation).toMatchObject({ ownerId: alice.uid, mode: 'voice', status: 'active' });
  });

  it('blocks unknown agents and other users from touching the conversation', async () => {
    const unknown = await call('createRealtimeSession', { agentId: 'does-not-exist' }, alice);
    expect(unknown.error.status).toBe('NOT_FOUND');
    const hijack = await call('endVoiceSession', { conversationId }, bob);
    expect(hijack.error.status).toBe('NOT_FOUND');
    const missing = await call('createRealtimeSession', {}, alice);
    expect(missing.error.status).toBe('INVALID_ARGUMENT');
  });

  it('records transcripts written by the browser and finalises usage', async () => {
    const db = env.authenticatedContext(alice.uid).firestore();
    const messages = collection(db, `conversations/${conversationId}/messages`);
    const base = { source: 'voice', ownerId: alice.uid, createdAt: serverTimestamp() };
    await addDoc(messages, { ...base, role: 'user', text: 'வணக்கம், how are you?', seq: 1 });
    await addDoc(messages, { ...base, role: 'assistant', text: 'I am well, thank you.', seq: 2 });

    const end = await call('endVoiceSession', { conversationId, usage: { inputTokens: 100, outputTokens: 50 } }, alice);
    expect(end.result.ok).toBe(true);
    // Idempotent: a second call must not double count.
    await call('endVoiceSession', { conversationId, usage: { inputTokens: 100, outputTokens: 50 } }, alice);

    const conversation = await readAsAdmin(`conversations/${conversationId}`);
    expect(conversation).toMatchObject({ status: 'ended', messageCount: 2, inputTokens: 100, outputTokens: 50, title: 'வணக்கம், how are you?' });
    expect(conversation.lastMessagePreview).toBe('I am well, thank you.');

    const usage = await withAdminDb(async (db) => {
      const snap = await getDocs(collection(db, 'usageDaily'));
      return snap.docs.map((d) => d.data()).find((d) => d.uid === alice.uid);
    });
    expect(usage).toMatchObject({ voiceSessions: 1, conversations: 1, inputTokens: 100, outputTokens: 50 });
  });

  it('resumes a conversation with earlier turns as context', async () => {
    const before = openAiRequests.length;
    const { result } = await call('createRealtimeSession', { agentId: 'poeage-assistant', conversationId }, alice);
    expect(result).toMatchObject({ resumed: true, conversationId, greeting: '' });
    const upstream = openAiRequests.slice(before).find((r) => r.url === '/v1/realtime/client_secrets');
    expect(upstream.body.session.instructions).toContain('User: வணக்கம், how are you?');
    expect(upstream.body.session.instructions).toContain('Assistant: I am well, thank you.');
    await call('endVoiceSession', { conversationId }, alice);
  });

  it('enforces the daily voice allowance', async () => {
    const limited = await signUp(`limited${Date.now()}@example.test`);
    await call('initializeUser', {}, limited);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    await withAdminDb((db) => setDoc(doc(db, `usageDaily/${limited.uid}_${day}`), { uid: limited.uid, date: day, voiceSeconds: 3600 }));
    const { error } = await call('createRealtimeSession', { agentId: 'poeage-assistant' }, limited);
    expect(error.status).toBe('RESOURCE_EXHAUSTED');
  });
});

describe('text chat', () => {
  let textConversationId;

  it('stores both turns and tracks usage', async () => {
    const { result, error } = await call('sendTextMessage', { agentId: 'english-coach', text: 'Hello coach' }, alice);
    expect(error).toBeUndefined();
    expect(result.reply).toBe('Fake reply');
    textConversationId = result.conversationId;

    const follow = await call('sendTextMessage', { conversationId: textConversationId, text: 'Second question' }, alice);
    expect(follow.result.conversationId).toBe(textConversationId);

    const conversation = await readAsAdmin(`conversations/${textConversationId}`);
    expect(conversation).toMatchObject({ mode: 'text', messageCount: 4, title: 'Hello coach', inputTokens: 24, outputTokens: 8 });

    const chatCalls = openAiRequests.filter((r) => r.url === '/v1/chat/completions');
    const last = chatCalls.at(-1).body.messages;
    expect(last.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
  });

  it('rejects empty and oversized input and foreign conversations', async () => {
    expect((await call('sendTextMessage', { agentId: 'english-coach', text: '   ' }, alice)).error.status).toBe('INVALID_ARGUMENT');
    expect((await call('sendTextMessage', { agentId: 'english-coach', text: 'x'.repeat(4001) }, alice)).error.status).toBe('INVALID_ARGUMENT');
    expect((await call('sendTextMessage', { conversationId: textConversationId, text: 'hi' }, bob)).error.status).toBe('NOT_FOUND');
  });

  it('deletes a conversation with its messages, owner only', async () => {
    expect((await call('deleteConversation', { conversationId: textConversationId }, bob)).error.status).toBe('NOT_FOUND');
    expect((await call('deleteConversation', { conversationId: textConversationId }, alice)).result.ok).toBe(true);
    expect(await readAsAdmin(`conversations/${textConversationId}`)).toBeNull();
    const remaining = await countDocs(`conversations/${textConversationId}/messages`);
    expect(remaining).toBe(0);
  });
});

describe('administration', () => {
  it('lets only admins change roles and disable users', async () => {
    expect((await call('adminSetUserRole', { uid: bob.uid, admin: true }, alice)).error.status).toBe('PERMISSION_DENIED');
    expect((await call('adminSetUserDisabled', { uid: bob.uid, disabled: true }, alice)).error.status).toBe('PERMISSION_DENIED');

    expect((await call('adminSetUserRole', { uid: root.uid, admin: false }, root)).error.status).toBe('FAILED_PRECONDITION');
    expect((await call('adminSetUserRole', { uid: bob.uid, admin: true }, root)).result.ok).toBe(true);
    expect(await readAsAdmin(`users/${bob.uid}`)).toMatchObject({ role: 'admin' });

    expect((await call('adminSetUserDisabled', { uid: bob.uid, disabled: true }, root)).result.ok).toBe(true);
    expect(await readAsAdmin(`users/${bob.uid}`)).toMatchObject({ disabled: true });
    const audit = await countDocs('auditLogs');
    expect(audit).toBe(2);
  });

  it('blocks disabled accounts from creating voice sessions', async () => {
    const stale = await call('createRealtimeSession', { agentId: 'poeage-assistant' }, bob);
    expect(['PERMISSION_DENIED', 'UNAUTHENTICATED']).toContain(stale.error.status);
  });
});

describe('account deletion', () => {
  it('requires confirmation and removes the user data', async () => {
    expect((await call('deleteMyAccount', {}, alice)).error.status).toBe('INVALID_ARGUMENT');
    expect((await call('deleteMyAccount', { confirm: true }, alice)).result.ok).toBe(true);
    expect(await readAsAdmin(`users/${alice.uid}`)).toBeNull();
    expect(await readAsAdmin(`conversations/${conversationId}`)).toBeNull();
  });
});
