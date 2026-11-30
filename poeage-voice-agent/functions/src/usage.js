import { db, FieldValue } from './admin.js';
import { USAGE_TIMEZONE } from './config.js';
import { dayKey } from './utils.js';

export const usageDocId = (uid, day) => `${uid}_${day}`;

export function todayKey() {
  return dayKey(new Date(), USAGE_TIMEZONE.value());
}

export async function getTodayUsage(uid) {
  const snap = await db.doc(`usageDaily/${usageDocId(uid, todayKey())}`).get();
  const data = snap.exists ? snap.data() : {};
  return {
    voiceSeconds: data.voiceSeconds || 0,
    textMessages: data.textMessages || 0,
  };
}

const COUNTER_FIELDS = ['voiceSeconds', 'voiceSessions', 'textMessages', 'inputTokens', 'outputTokens', 'conversations'];

/**
 * Adds usage to the per-user daily document, the global daily rollup and the lifetime totals.
 * Runs in a transaction so "active users" is only incremented the first time a user is seen that day.
 */
export async function recordUsage(uid, deltas = {}) {
  const day = todayKey();
  const userRef = db.doc(`usageDaily/${usageDocId(uid, day)}`);
  const dayRef = db.doc(`statsDaily/${day}`);
  const totalRef = db.doc('stats/global');

  await db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    const firstOfDay = !userSnap.exists;

    const counters = {};
    for (const field of COUNTER_FIELDS) {
      if (deltas[field]) counters[field] = FieldValue.increment(deltas[field]);
    }

    tx.set(userRef, { uid, date: day, updatedAt: FieldValue.serverTimestamp(), ...counters }, { merge: true });
    tx.set(
      dayRef,
      {
        date: day,
        updatedAt: FieldValue.serverTimestamp(),
        ...counters,
        ...(firstOfDay ? { activeUsers: FieldValue.increment(1) } : {}),
      },
      { merge: true },
    );

    const totals = { updatedAt: FieldValue.serverTimestamp() };
    if (deltas.voiceSeconds) totals.totalVoiceSeconds = FieldValue.increment(deltas.voiceSeconds);
    if (deltas.textMessages) totals.totalTextMessages = FieldValue.increment(deltas.textMessages);
    if (deltas.conversations) totals.totalConversations = FieldValue.increment(deltas.conversations);
    tx.set(totalRef, totals, { merge: true });
  });
}

export async function recordNewUser() {
  const batch = db.batch();
  batch.set(db.doc(`statsDaily/${todayKey()}`), { date: todayKey(), newUsers: FieldValue.increment(1) }, { merge: true });
  batch.set(db.doc('stats/global'), { totalUsers: FieldValue.increment(1) }, { merge: true });
  await batch.commit();
}
