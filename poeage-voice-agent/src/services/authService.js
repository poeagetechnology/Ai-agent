import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  deleteUser,
  onAuthStateChanged,
} from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { appSettings, getFirebase } from '../config/firebase.js';
import { DEFAULT_PREFERENCES } from '../lib/constants.js';
import { deleteFreeConversation } from './freeService.js';

export function subscribeToAuth(callback) {
  return onAuthStateChanged(getFirebase().auth, callback);
}

let registration = null;

/** Lets the auth listener wait until the display name is saved before the profile is created. */
export const waitForRegistration = () => registration ?? Promise.resolve();

export async function registerWithEmail({ name, email, password }) {
  const { auth } = getFirebase();
  let release;
  registration = new Promise((resolve) => {
    release = resolve;
  });
  try {
    const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await updateProfile(credential.user, { displayName: name.trim() });
    // Verification is best effort: a failed email must not block registration.
    await sendEmailVerification(credential.user).catch(() => {});
    return credential.user;
  } finally {
    release();
  }
}

export function loginWithEmail({ email, password }) {
  return signInWithEmailAndPassword(getFirebase().auth, email.trim(), password);
}

export function loginWithGoogle() {
  return signInWithPopup(getFirebase().auth, new GoogleAuthProvider());
}

export function logout() {
  return signOut(getFirebase().auth);
}

export function requestPasswordReset(email) {
  return sendPasswordResetEmail(getFirebase().auth, email.trim());
}

export function resendVerificationEmail() {
  const user = getFirebase().auth.currentUser;
  if (!user) throw new Error('Not signed in');
  return sendEmailVerification(user);
}

/**
 * Creates the profile (and, with Cloud Functions, seeds agents and applies admin bootstrap).
 * On the free Spark plan there are no functions, so the browser creates its own profile.
 */
export async function initializeUser() {
  if (!appSettings.openaiEnabled) return ensureProfileInBrowser();
  const { functions, auth } = getFirebase();
  const { data } = await httpsCallable(functions, 'initializeUser')();
  if (data.refreshToken && auth.currentUser) await auth.currentUser.getIdToken(true);
  return data;
}

async function ensureProfileInBrowser() {
  const { auth, db } = getFirebase();
  const user = auth.currentUser;
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    const email = user.email ? user.email.toLowerCase() : null;
    await setDoc(ref, {
      uid: user.uid,
      email,
      emailVerified: user.emailVerified,
      displayName: user.displayName || (email ? email.split('@')[0] : 'Poeage user'),
      photoURL: user.photoURL || null,
      role: 'user',
      disabled: false,
      provider: user.providerData[0]?.providerId || 'password',
      preferences: { ...DEFAULT_PREFERENCES },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
    });
    return { created: true };
  }

  if (snap.data().disabled === true) {
    const error = new Error('This account has been disabled.');
    error.code = 'auth/user-disabled';
    throw error;
  }
  const profile = snap.data();
  await updateDoc(ref, {
    displayName: profile.displayName,
    preferences: profile.preferences || {},
    photoURL: profile.photoURL ?? null,
    lastLoginAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return { created: false };
}

/** Admin = `admin` custom claim (OpenAI/Functions mode) or a document in /admins/{uid} (free mode). */
export async function readIsAdmin(forceRefresh = false) {
  const { auth, db } = getFirebase();
  const user = auth.currentUser;
  if (!user) return false;
  const result = await user.getIdTokenResult(forceRefresh);
  if (result.claims.admin === true) return true;
  try {
    return (await getDoc(doc(db, 'admins', user.uid))).exists();
  } catch {
    return false;
  }
}

export function reloadCurrentUser() {
  const user = getFirebase().auth.currentUser;
  return user ? user.reload() : Promise.resolve();
}

async function deleteCollectionDocs(snapshot) {
  for (const item of snapshot.docs) await deleteDoc(item.ref);
}

export async function deleteAccount() {
  const { functions, auth, db } = getFirebase();
  if (appSettings.openaiEnabled) {
    await httpsCallable(functions, 'deleteMyAccount')({ confirm: true });
    await signOut(auth);
    return;
  }

  // Free mode: remove the user's own data from the browser, then the Firebase account.
  const uid = auth.currentUser.uid;
  const owned = await getDocs(query(collection(db, 'conversations'), where('ownerId', '==', uid)));
  for (const item of owned.docs) await deleteFreeConversation(item.id);
  await deleteCollectionDocs(await getDocs(query(collection(db, 'agents'), where('ownerId', '==', uid))));
  await deleteCollectionDocs(await getDocs(query(collection(db, 'freeUsageDaily'), where('uid', '==', uid))));
  await deleteDoc(doc(db, 'users', uid));
  await deleteUser(auth.currentUser);
}
