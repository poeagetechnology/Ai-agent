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

// Poeage's Firebase web app. These are public identifiers, not secrets: access is controlled by the security rules.
const DEFAULT_CONFIG = {
  apiKey: 'AIzaSyBThCkC_WAt48dcctjfHjAvmnHJyOSgOMI',
  authDomain: 'poeage-ai-agent.firebaseapp.com',
  projectId: 'poeage-ai-agent',
  storageBucket: 'poeage-ai-agent.firebasestorage.app',
  messagingSenderId: '411812441947',
  appId: '1:411812441947:web:37981ee5fe41e6c0f5b47e',
  measurementId: 'G-BTKC4QSZPG',
};

const envConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
};

// Any VITE_FIREBASE_* value replaces the whole default, so two projects are never mixed.
export const firebaseConfig = Object.values(envConfig).some(Boolean) ? envConfig : DEFAULT_CONFIG;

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

/** Starts Google Analytics on production builds only. Never throws: analytics must not break the app. */
export async function startAnalytics() {
  if (!env.PROD || useEmulators || !isConfigured || !firebaseConfig.measurementId) return null;
  try {
    const { getAnalytics, isSupported } = await import('firebase/analytics');
    return (await isSupported()) ? getAnalytics(getFirebase().app) : null;
  } catch (error) {
    console.warn('Analytics is unavailable', error);
    return null;
  }
}
