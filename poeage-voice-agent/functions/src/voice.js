import { onCall, HttpsError } from 'firebase-functions/https';
import { logger } from 'firebase-functions/logger';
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
import {
  REGION,
  OPENAI_API_KEY,
  REALTIME_MODEL,
  TRANSCRIBE_MODEL,
  DAILY_VOICE_LIMIT_MINUTES,
  MAX_SESSION_MINUTES,
  LIMITS,
} from './config.js';
import { buildInstructions } from './agents.js';
import { buildRealtimeSession, createRealtimeClientSecret } from './openai.js';
import { getTodayUsage, recordUsage } from './usage.js';
import { clampInt, previewFromText, safetyIdentifier, segmentSeconds, titleFromText } from './utils.js';

const DEFAULT_VOICE_TITLE = 'Voice conversation';

/**
 * Closes the running voice segment of a conversation exactly once and bills the time.
 * Safe to call repeatedly (client hang-up, reconnect, scheduled cleanup).
 */
export async function closeVoiceSegment(conversationRef, { status = 'ended', inputTokens = 0, outputTokens = 0 } = {}) {
  const maxSeconds = MAX_SESSION_MINUTES.value() * 60;

  const [countSnap, recentSnap] = await Promise.all([
    conversationRef.collection('messages').count().get(),
    conversationRef.collection('messages').orderBy('seq').limit(6).get(),
  ]);
  const firstUserMessage = recentSnap.docs.map((doc) => doc.data()).find((message) => message.role === 'user');
  const lastSnap = await conversationRef.collection('messages').orderBy('seq', 'desc').limit(1).get();
  const lastMessage = lastSnap.docs[0]?.data();

  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(conversationRef);
    if (!snap.exists) return null;
    const data = snap.data();
    if (data.status !== 'active' || !data.segmentStartedAt) return null;

    const seconds = segmentSeconds(data.segmentStartedAt.toMillis(), Date.now(), maxSeconds, LIMITS.staleSessionGraceSeconds);
    const update = {
      status,
      segmentStartedAt: null,
      endedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      durationSeconds: FieldValue.increment(seconds),
      messageCount: countSnap.data().count,
      inputTokens: FieldValue.increment(inputTokens),
      outputTokens: FieldValue.increment(outputTokens),
    };
    if (lastMessage) update.lastMessagePreview = previewFromText(lastMessage.text);
    if (data.title === DEFAULT_VOICE_TITLE && firstUserMessage) update.title = titleFromText(firstUserMessage.text, DEFAULT_VOICE_TITLE);
    tx.update(conversationRef, update);
    return { ownerId: data.ownerId, seconds };
  });

  if (result) {
    await recordUsage(result.ownerId, { voiceSeconds: result.seconds, inputTokens, outputTokens });
  }
  return result;
}

export const createRealtimeSession = onCall(
  { region: REGION, secrets: [OPENAI_API_KEY], timeoutSeconds: 30, memory: '256MiB' },
  async (request) => {
    const authData = requireAuth(request);
    const uid = authData.uid;
    const agentId = requireString(request.data?.agentId, 'agentId', { max: 128 });
    const language = optionalLanguage(request.data?.language);
    const resumeId = request.data?.conversationId
      ? requireString(request.data.conversationId, 'conversationId', { max: 128 })
      : null;

    const user = await requireActiveUser(authData);
    const agent = await loadAccessibleAgent(agentId, uid);

    const dailyLimitSeconds = DAILY_VOICE_LIMIT_MINUTES.value() * 60;
    const usage = await getTodayUsage(uid);
    const remainingToday = dailyLimitSeconds - usage.voiceSeconds;
    if (remainingToday < LIMITS.minRemainingVoiceSeconds) {
      throw new HttpsError(
        'resource-exhausted',
        `You have used today's voice allowance of ${DAILY_VOICE_LIMIT_MINUTES.value()} minutes. It resets tomorrow.`,
      );
    }
    const maxSessionSeconds = Math.min(MAX_SESSION_MINUTES.value() * 60, remainingToday);

    // Only one live voice session per user: close anything left over from a dropped connection.
    const openSnap = await db
      .collection('conversations')
      .where('ownerId', '==', uid)
      .where('status', '==', 'active')
      .get();
    for (const doc of openSnap.docs) {
      await closeVoiceSegment(doc.ref, { status: doc.id === resumeId ? 'ended' : 'expired' });
    }

    let conversationRef;
    let history = [];
    let resumed = false;
    if (resumeId) {
      const owned = await loadOwnedConversation(resumeId, uid);
      if (owned.data.mode !== 'voice' || owned.data.agentId !== agent.id) {
        throw new HttpsError('failed-precondition', 'This conversation cannot be resumed.');
      }
      conversationRef = owned.ref;
      history = await loadRecentMessages(conversationRef, LIMITS.historyMessages);
      resumed = true;
    } else {
      conversationRef = db.collection('conversations').doc();
    }

    const instructions = buildInstructions(agent, { language, userName: user.displayName, history });
    const session = buildRealtimeSession({
      model: REALTIME_MODEL.value(),
      transcribeModel: TRANSCRIBE_MODEL.value(),
      instructions,
      voice: agent.voice,
      language: language ?? agent.language,
    });

    const secret = await createRealtimeClientSecret({
      apiKey: OPENAI_API_KEY.value(),
      session,
      ttlSeconds: LIMITS.clientSecretTtlSeconds,
      safetyId: safetyIdentifier(uid),
    });

    const now = FieldValue.serverTimestamp();
    if (resumed) {
      await conversationRef.update({
        status: 'active',
        segmentStartedAt: now,
        updatedAt: now,
        reconnectCount: FieldValue.increment(1),
      });
      await recordUsage(uid, { voiceSessions: 1 });
    } else {
      await conversationRef.set({
        ownerId: uid,
        ownerEmail: user.email ?? null,
        agentId: agent.id,
        agentName: agent.name,
        mode: 'voice',
        engine: 'openai',
        language: language ?? agent.language,
        voice: agent.voice,
        model: REALTIME_MODEL.value(),
        title: DEFAULT_VOICE_TITLE,
        status: 'active',
        startedAt: now,
        segmentStartedAt: now,
        endedAt: null,
        durationSeconds: 0,
        messageCount: 0,
        reconnectCount: 0,
        inputTokens: 0,
        outputTokens: 0,
        lastMessagePreview: '',
        createdAt: now,
        updatedAt: now,
      });
      await recordUsage(uid, { voiceSessions: 1, conversations: 1 });
    }

    logger.info('Realtime session created', { uid, conversationId: conversationRef.id, agentId: agent.id, resumed });

    return {
      clientSecret: secret.value,
      expiresAt: secret.expiresAt,
      conversationId: conversationRef.id,
      resumed,
      model: REALTIME_MODEL.value(),
      maxSessionSeconds,
      agent: { id: agent.id, name: agent.name, voice: agent.voice, language: language ?? agent.language },
      greeting: resumed ? '' : agent.greeting || '',
    };
  },
);

export const endVoiceSession = onCall({ region: REGION, timeoutSeconds: 30 }, async (request) => {
  const authData = requireAuth(request);
  const conversationId = requireString(request.data?.conversationId, 'conversationId', { max: 128 });
  const { ref, data } = await loadOwnedConversation(conversationId, authData.uid);
  if (data.mode !== 'voice') {
    throw new HttpsError('failed-precondition', 'Not a voice conversation.');
  }

  const result = await closeVoiceSegment(ref, {
    status: 'ended',
    inputTokens: clampInt(request.data?.usage?.inputTokens ?? 0, 0, 5_000_000),
    outputTokens: clampInt(request.data?.usage?.outputTokens ?? 0, 0, 5_000_000),
  });

  return { ok: true, durationSeconds: result?.seconds ?? 0 };
});
