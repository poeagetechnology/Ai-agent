import { addDoc, collection, deleteDoc, doc, getCountFromServer, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { appSettings, getFirebase } from '../config/firebase.js';

const call = (name, data) => httpsCallable(getFirebase().functions, name)(data).then((result) => result.data);
const mapDocs = (snap) => snap.docs.map((item) => ({ id: item.id, ...item.data() }));

export function subscribeUsers(onData, onError, max = 300) {
  const { db } = getFirebase();
  return onSnapshot(query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(max)), (snap) => onData(mapDocs(snap)), onError);
}

export function subscribeAuditLogs(onData, onError, max = 50) {
  const { db } = getFirebase();
  return onSnapshot(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(max)), (snap) => onData(mapDocs(snap)), onError);
}

function audit(action, targetUid) {
  const { db, auth } = getFirebase();
  return addDoc(collection(db, 'auditLogs'), {
    actorUid: auth.currentUser.uid,
    action,
    targetUid,
    details: {},
    createdAt: serverTimestamp(),
  });
}

/** With Cloud Functions the role is a custom claim; on the free plan it is a document in /admins. */
export async function setUserAdmin(uid, admin) {
  if (appSettings.openaiEnabled) return call('adminSetUserRole', { uid, admin });
  const { db } = getFirebase();
  if (admin) await setDoc(doc(db, 'admins', uid), { createdAt: serverTimestamp() });
  else await deleteDoc(doc(db, 'admins', uid));
  await updateDoc(doc(db, 'users', uid), { role: admin ? 'admin' : 'user', updatedAt: serverTimestamp() });
  await audit(admin ? 'grant_admin' : 'revoke_admin', uid);
  return { ok: true };
}

/** Free mode enforcement: the flag blocks new conversations/agents in the security rules and signs the user out. */
export async function setUserDisabled(uid, disabled) {
  if (appSettings.openaiEnabled) return call('adminSetUserDisabled', { uid, disabled });
  const { db } = getFirebase();
  await updateDoc(doc(db, 'users', uid), { disabled, updatedAt: serverTimestamp() });
  await audit(disabled ? 'disable_user' : 'enable_user', uid);
  return { ok: true };
}

export async function countDocuments(collectionName) {
  const { db } = getFirebase();
  const snap = await getCountFromServer(collection(db, collectionName));
  return snap.data().count;
}
