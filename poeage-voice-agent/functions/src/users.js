import { onCall, HttpsError } from 'firebase-functions/https';
import { logger } from 'firebase-functions/logger';
import { db, auth, bucket, FieldValue, requireAuth, requireAdmin, requireString } from './admin.js';
import { REGION, ADMIN_EMAILS } from './config.js';
import { DEFAULT_AGENTS } from './agents.js';
import { recordNewUser } from './usage.js';
import { parseEmailList } from './utils.js';

async function seedSystemAgents() {
  const existing = await db.collection('agents').where('ownerId', '==', null).limit(1).get();
  if (!existing.empty) return;

  const batch = db.batch();
  for (const { id, ...agent } of DEFAULT_AGENTS) {
    batch.set(db.doc(`agents/${id}`), {
      ...agent,
      enabled: true,
      ownerId: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();
}

/**
 * Idempotent bootstrap called by the client after every sign-in: creates the profile,
 * seeds the built-in agents on first run and promotes configured (verified) admin emails.
 */
export const initializeUser = onCall({ region: REGION, timeoutSeconds: 30 }, async (request) => {
  const { uid } = requireAuth(request);
  const authUser = await auth.getUser(uid);
  const email = authUser.email ? authUser.email.toLowerCase() : null;

  let claims = authUser.customClaims || {};
  let claimsChanged = false;
  const shouldBeAdmin =
    Boolean(email) && authUser.emailVerified && parseEmailList(ADMIN_EMAILS.value()).includes(email);
  if (shouldBeAdmin && claims.admin !== true) {
    claims = { ...claims, admin: true };
    await auth.setCustomUserClaims(uid, claims);
    claimsChanged = true;
    logger.info('Granted admin role to configured administrator', { uid });
  }

  const role = claims.admin === true ? 'admin' : 'user';
  const userRef = db.doc(`users/${uid}`);
  let created = false;

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    if (!snap.exists) {
      created = true;
      tx.set(userRef, {
        uid,
        email,
        emailVerified: authUser.emailVerified,
        displayName: authUser.displayName || (email ? email.split('@')[0] : 'Poeage user'),
        photoURL: authUser.photoURL || null,
        role,
        disabled: false,
        provider: authUser.providerData[0]?.providerId || 'password',
        preferences: { language: 'default', defaultAgentId: null, showTranscript: true, autoGreeting: true },
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        lastLoginAt: FieldValue.serverTimestamp(),
      });
      return;
    }
    if (snap.data().disabled === true) {
      throw new HttpsError('permission-denied', 'This account has been disabled.');
    }
    tx.update(userRef, { email, emailVerified: authUser.emailVerified, role, lastLoginAt: FieldValue.serverTimestamp() });
  });

  if (created) await recordNewUser();
  await seedSystemAgents();

  return { role, created, refreshToken: claimsChanged };
});

/** Permanently deletes the caller's data and Firebase account. */
export const deleteMyAccount = onCall({ region: REGION, timeoutSeconds: 300 }, async (request) => {
  const { uid } = requireAuth(request);
  if (request.data?.confirm !== true) {
    throw new HttpsError('invalid-argument', 'Confirmation is required.');
  }

  const [conversations, agents, usage] = await Promise.all([
    db.collection('conversations').where('ownerId', '==', uid).get(),
    db.collection('agents').where('ownerId', '==', uid).get(),
    db.collection('usageDaily').where('uid', '==', uid).get(),
  ]);

  for (const doc of [...conversations.docs, ...agents.docs, ...usage.docs]) {
    await db.recursiveDelete(doc.ref);
  }
  await db.doc(`users/${uid}`).delete();
  await bucket()
    .deleteFiles({ prefix: `avatars/${uid}/` })
    .catch((error) => logger.warn('Avatar cleanup failed', { uid, message: error?.message }));
  await auth.deleteUser(uid);

  logger.info('Account deleted', { uid });
  return { ok: true };
});

async function audit(actorUid, action, targetUid, details = {}) {
  await db.collection('auditLogs').add({
    actorUid,
    action,
    targetUid,
    details,
    createdAt: FieldValue.serverTimestamp(),
  });
}

export const adminSetUserRole = onCall({ region: REGION, timeoutSeconds: 30 }, async (request) => {
  const actor = requireAdmin(request);
  const targetUid = requireString(request.data?.uid, 'uid', { max: 128 });
  if (typeof request.data?.admin !== 'boolean') {
    throw new HttpsError('invalid-argument', '"admin" must be true or false.');
  }
  if (targetUid === actor.uid) {
    throw new HttpsError('failed-precondition', 'You cannot change your own role.');
  }

  const target = await auth.getUser(targetUid).catch(() => {
    throw new HttpsError('not-found', 'User not found.');
  });
  const claims = { ...(target.customClaims || {}) };
  if (request.data.admin) claims.admin = true;
  else delete claims.admin;

  await auth.setCustomUserClaims(targetUid, claims);
  await db.doc(`users/${targetUid}`).set(
    { role: request.data.admin ? 'admin' : 'user', updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
  await audit(actor.uid, request.data.admin ? 'grant_admin' : 'revoke_admin', targetUid);
  return { ok: true };
});

export const adminSetUserDisabled = onCall({ region: REGION, timeoutSeconds: 30 }, async (request) => {
  const actor = requireAdmin(request);
  const targetUid = requireString(request.data?.uid, 'uid', { max: 128 });
  if (typeof request.data?.disabled !== 'boolean') {
    throw new HttpsError('invalid-argument', '"disabled" must be true or false.');
  }
  if (targetUid === actor.uid) {
    throw new HttpsError('failed-precondition', 'You cannot disable your own account.');
  }

  await auth.updateUser(targetUid, { disabled: request.data.disabled }).catch(() => {
    throw new HttpsError('not-found', 'User not found.');
  });
  if (request.data.disabled) await auth.revokeRefreshTokens(targetUid);
  await db.doc(`users/${targetUid}`).set(
    { disabled: request.data.disabled, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
  await audit(actor.uid, request.data.disabled ? 'disable_user' : 'enable_user', targetUid);
  return { ok: true };
});
