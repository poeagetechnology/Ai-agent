import { onCall, HttpsError } from 'firebase-functions/https';
import {
  db,
  FieldValue,
  requireAuth,
  requireString,
  optionalLanguage,
  requireActiveUser,
  loadAccessibleAgent,
  loadOwnedConversation,
  loadRecentMessages,
} from './admin.js';
import { REGION, OPENAI_API_KEY, TEXT_MODEL, DAILY_TEXT_LIMIT, LIMITS } from './config.js';
import { buildInstructions } from './agents.js';
import { createChatCompletion } from './openai.js';
import { getTodayUsage, recordUsage } from './usage.js';
import { previewFromText, safetyIdentifier, titleFromText } from './utils.js';
import { closeVoiceSegment } from './voice.js';

export const sendTextMessage = onCall(
  { region: REGION, secrets: [OPENAI_API_KEY], timeoutSeconds: 60, memory: '256MiB' },
  async (request) => {
    const authData = requireAuth(request);
    const uid = authData.uid;
    const text = requireString(request.data?.text, 'text', { max: LIMITS.textMessageChars });
    const language = optionalLanguage(request.data?.language);

    const user = await requireActiveUser(authData);

    const usage = await getTodayUsage(uid);
    if (usage.textMessages >= DAILY_TEXT_LIMIT.value()) {
      throw new HttpsError('resource-exhausted', `You have reached today's limit of ${DAILY_TEXT_LIMIT.value()} text messages.`);
    }

    let conversationRef;
    let agent;
    let history = [];
    let isNew = false;

    if (request.data?.conversationId) {
      const conversationId = requireString(request.data.conversationId, 'conversationId', { max: 128 });
      const owned = await loadOwnedConversation(conversationId, uid);
      if (owned.data.mode !== 'text') {
        throw new HttpsError('failed-precondition', 'This is a voice conversation; open a text chat instead.');
      }
      if ((owned.data.messageCount || 0) >= LIMITS.maxTextTurnsPerConversation * 2) {
        throw new HttpsError('failed-precondition', 'This conversation is full. Please start a new chat.');
      }
      conversationRef = owned.ref;
      agent = await loadAccessibleAgent(owned.data.agentId, uid);
      history = await loadRecentMessages(conversationRef, LIMITS.historyMessages);
    } else {
      const agentId = requireString(request.data?.agentId, 'agentId', { max: 128 });
      agent = await loadAccessibleAgent(agentId, uid);
      conversationRef = db.collection('conversations').doc();
      isNew = true;
    }

    const system = buildInstructions(agent, { language, userName: user.displayName });
    const textStyle =
      '\n\nThis is a text chat. You may use short paragraphs and simple lists, but keep replies compact and in the same language as the user.';
    const reply = await createChatCompletion({
      apiKey: OPENAI_API_KEY.value(),
      model: TEXT_MODEL.value(),
      safetyId: safetyIdentifier(uid),
      messages: [
        { role: 'system', content: system + textStyle },
        ...history.map((message) => ({ role: message.role, content: message.text })),
        { role: 'user', content: text },
      ],
    });

    const assistantRef = conversationRef.collection('messages').doc();
    const userMessageRef = conversationRef.collection('messages').doc();
    const now = FieldValue.serverTimestamp();

    await db.runTransaction(async (tx) => {
      let base = 0;
      if (!isNew) {
        const snap = await tx.get(conversationRef);
        base = snap.exists ? snap.data().messageCount || 0 : 0;
      }

      tx.set(userMessageRef, { role: 'user', text, source: 'text', seq: base + 1, ownerId: uid, createdAt: now });
      tx.set(assistantRef, { role: 'assistant', text: reply.text, source: 'text', seq: base + 2, ownerId: uid, createdAt: now });

      if (isNew) {
        tx.set(conversationRef, {
          ownerId: uid,
          ownerEmail: user.email ?? null,
          agentId: agent.id,
          agentName: agent.name,
          mode: 'text',
          engine: 'openai',
          language: language ?? agent.language,
          voice: null,
          model: TEXT_MODEL.value(),
          title: titleFromText(text),
          status: 'open',
          startedAt: now,
          segmentStartedAt: null,
          endedAt: null,
          durationSeconds: 0,
          messageCount: 2,
          reconnectCount: 0,
          inputTokens: reply.inputTokens,
          outputTokens: reply.outputTokens,
          lastMessagePreview: previewFromText(reply.text),
          createdAt: now,
          updatedAt: now,
        });
      } else {
        tx.update(conversationRef, {
          messageCount: FieldValue.increment(2),
          inputTokens: FieldValue.increment(reply.inputTokens),
          outputTokens: FieldValue.increment(reply.outputTokens),
          lastMessagePreview: previewFromText(reply.text),
          updatedAt: now,
        });
      }
    });

    await recordUsage(uid, {
      textMessages: 1,
      inputTokens: reply.inputTokens,
      outputTokens: reply.outputTokens,
      ...(isNew ? { conversations: 1 } : {}),
    });

    return {
      conversationId: conversationRef.id,
      userMessageId: userMessageRef.id,
      assistantMessageId: assistantRef.id,
      reply: reply.text,
    };
  },
);

export const deleteConversation = onCall({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const authData = requireAuth(request);
  const conversationId = requireString(request.data?.conversationId, 'conversationId', { max: 128 });
  const { ref, data } = await loadOwnedConversation(conversationId, authData.uid);
  if (data.status === 'active') await closeVoiceSegment(ref, { status: 'ended' });
  await db.recursiveDelete(ref);
  return { ok: true };
});
