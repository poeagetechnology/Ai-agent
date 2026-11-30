import { doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { updateProfile } from 'firebase/auth';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { getFirebase } from '../config/firebase.js';

export function subscribeProfile(uid, onData, onError) {
  const { db } = getFirebase();
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => onData(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    onError,
  );
}

export async function updateUserProfile(uid, { displayName, photoURL, preferences }) {
  const { db, auth } = getFirebase();
  await updateDoc(doc(db, 'users', uid), {
    displayName: displayName.trim(),
    photoURL: photoURL ?? null,
    preferences,
    updatedAt: serverTimestamp(),
  });
  if (auth.currentUser) {
    await updateProfile(auth.currentUser, { displayName: displayName.trim(), photoURL: photoURL ?? null });
  }
}

export async function uploadAvatar(uid, file) {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > 2 * 1024 * 1024) throw new Error('Image must be smaller than 2 MB.');
  const { storage } = getFirebase();
  const extension = file.type.split('/')[1] || 'png';
  const fileRef = ref(storage, `avatars/${uid}/profile-${Date.now()}.${extension}`);
  await uploadBytes(fileRef, file, { contentType: file.type });
  return getDownloadURL(fileRef);
}
