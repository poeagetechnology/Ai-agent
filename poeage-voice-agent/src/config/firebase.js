import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  connectFirestoreEmulator,
} from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { getStorage, connectStorageEmulator } from 'firebase/storage';

const env = import.meta.env;

export const useEmulators = env.VITE_USE_EMULATORS === 'true';

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

const REQUIRED = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'appId'];
export const missingConfig = REQUIRED.filter((key) => !firebaseConfig[key]);
export const isConfigured = missingConfig.length === 0;

export const appSettings = {
  dailyVoiceLimitMinutes: Number(env.VITE_DAILY_VOICE_LIMIT_MINUTES) || 60,
  usageTimeZone: env.VITE_USAGE_TIMEZONE || 'Asia/Kolkata',
  // The OpenAI mode needs Cloud Functions (paid Blaze plan). Off by default: the app runs on the free Spark plan.
  openaiEnabled: env.VITE_ENABLE_OPENAI === 'true',
};

let services = null;

/** Lazily creates Firebase services so a missing config renders a helpful screen instead of crashing. */
export function getFirebase() {
  if (!isConfigured) throw new Error(`Firebase is not configured. Missing: ${missingConfig.join(', ')}`);
  if (services) return services;

  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const firestore = initializeFirestore(app, {
    localCache: useEmulators
      ? memoryLocalCache()
      : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  const functions = getFunctions(app, env.VITE_FUNCTIONS_REGION || 'us-central1');
  const storage = getStorage(app);

  if (useEmulators) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(firestore, '127.0.0.1', 8080);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
    connectStorageEmulator(storage, '127.0.0.1', 9199);
  }

  services = { app, auth, db: firestore, functions, storage };
  return services;
}
