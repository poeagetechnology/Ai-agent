import { onSchedule } from 'firebase-functions/scheduler';
import { logger } from 'firebase-functions/logger';
import { db, Timestamp } from './admin.js';
import { REGION, MAX_SESSION_MINUTES, LIMITS } from './config.js';
import { closeVoiceSegment } from './voice.js';

/** Safety net: ends voice sessions whose browser disappeared without calling endVoiceSession. */
export const cleanupStaleSessions = onSchedule(
  { region: REGION, schedule: 'every 15 minutes', timeoutSeconds: 120 },
  async () => {
    const cutoff = Timestamp.fromMillis(
      Date.now() - (MAX_SESSION_MINUTES.value() * 60 + LIMITS.staleSessionGraceSeconds) * 1000,
    );
    const stale = await db
      .collection('conversations')
      .where('status', '==', 'active')
      .where('segmentStartedAt', '<', cutoff)
      .limit(200)
      .get();

    let closed = 0;
    for (const doc of stale.docs) {
      const result = await closeVoiceSegment(doc.ref, { status: 'expired' });
      if (result) closed += 1;
    }
    logger.info('Stale voice sessions cleaned', { checked: stale.size, closed });
  },
);
