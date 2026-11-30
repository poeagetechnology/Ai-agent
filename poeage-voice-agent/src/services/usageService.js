import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { getFirebase } from '../config/firebase.js';

const mapDocs = (snap) => snap.docs.map((item) => ({ id: item.id, ...item.data() }));
const COUNTERS = ['voiceSeconds', 'voiceSessions', 'textMessages', 'inputTokens', 'outputTokens', 'conversations'];

/**
 * Combines OpenAI-mode usage (usageDaily, written by Cloud Functions) with free-mode usage
 * (freeUsageDaily, written by the browser). Rows are summed per user and day.
 */
export function mergeUsageRows(...lists) {
  const merged = new Map();
  for (const row of lists.flat()) {
    const key = `${row.uid ?? ''}_${row.date}`;
    const target = merged.get(key) ?? { uid: row.uid, date: row.date };
    for (const field of COUNTERS) target[field] = (target[field] || 0) + (row[field] || 0);
    merged.set(key, target);
  }
  return [...merged.values()];
}

function subscribeBoth(buildQuery, onData, onError) {
  const { db } = getFirebase();
  let main = [];
  let free = [];
  const emit = () => onData(mergeUsageRows(main, free));
  const unsubMain = onSnapshot(buildQuery(collection(db, 'usageDaily')), (snap) => {
    main = mapDocs(snap);
    emit();
  }, onError);
  const unsubFree = onSnapshot(buildQuery(collection(db, 'freeUsageDaily')), (snap) => {
    free = mapDocs(snap);
    emit();
  }, onError);
  return () => {
    unsubMain();
    unsubFree();
  };
}

export function subscribeMyUsage(uid, days, onData, onError) {
  return subscribeBoth(
    (ref) => query(ref, where('uid', '==', uid), orderBy('date', 'desc'), limit(days)),
    (rows) => onData(rows.sort((a, b) => b.date.localeCompare(a.date))),
    onError,
  );
}

/** Admin only: every user's usage since a YYYY-MM-DD date. */
export function subscribeUsageSince(startDate, onData, onError) {
  return subscribeBoth((ref) => query(ref, where('date', '>=', startDate), limit(5000)), onData, onError);
}
