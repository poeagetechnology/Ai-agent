const AUTH_MESSAGES = {
  'auth/invalid-email': 'That email address does not look right.',
  'auth/user-disabled': 'This account has been disabled. Contact support.',
  'auth/user-not-found': 'Incorrect email or password.',
  'auth/wrong-password': 'Incorrect email or password.',
  'auth/invalid-credential': 'Incorrect email or password.',
  'auth/email-already-in-use': 'An account with this email already exists. Try signing in.',
  'auth/weak-password': 'Choose a stronger password (at least 8 characters).',
  'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
  'auth/network-request-failed': 'Network error. Check your connection and try again.',
  'auth/popup-closed-by-user': 'Sign-in was cancelled.',
  'auth/cancelled-popup-request': 'Sign-in was cancelled.',
  'auth/popup-blocked': 'Your browser blocked the sign-in popup. Allow popups and retry.',
  'auth/requires-recent-login': 'For security, please sign in again and retry.',
};

const FUNCTION_MESSAGES = {
  'functions/unauthenticated': 'Your session has expired. Please sign in again.',
  'functions/permission-denied': 'You do not have permission to do that.',
  'functions/resource-exhausted': 'A usage limit has been reached.',
  'functions/unavailable': 'The service is temporarily unavailable. Please try again.',
  'functions/deadline-exceeded': 'The request timed out. Please try again.',
  'functions/not-found': 'That item could not be found.',
  'functions/internal': 'Something went wrong on our side. Please try again.',
};

const MEDIA_MESSAGES = {
  NotAllowedError: 'Microphone access was blocked. Allow the microphone in your browser address bar, then try again.',
  PermissionDeniedError: 'Microphone access was blocked. Allow the microphone in your browser address bar, then try again.',
  NotFoundError: 'No microphone was found. Connect a microphone and try again.',
  DevicesNotFoundError: 'No microphone was found. Connect a microphone and try again.',
  NotReadableError: 'Your microphone is being used by another application.',
  TrackStartError: 'Your microphone is being used by another application.',
  OverconstrainedError: 'The selected microphone is not available.',
  SecurityError: 'Microphone access requires a secure (HTTPS) connection.',
};

/** Converts any thrown value into a message that is safe and useful to show a user. */
export function friendlyError(error, fallback = 'Something went wrong. Please try again.') {
  if (!error) return fallback;
  const code = error.code || '';

  if (AUTH_MESSAGES[code]) return AUTH_MESSAGES[code];
  if (MEDIA_MESSAGES[error.name]) return MEDIA_MESSAGES[error.name];
  if (error.name === 'RealtimeError') return error.message;

  if (code.startsWith('functions/')) {
    // Server-authored messages (limits, validation) are written for end users.
    if (error.message && !/^(internal|unavailable)$/i.test(error.message)) return error.message;
    return FUNCTION_MESSAGES[code] || fallback;
  }

  if (code === 'permission-denied') return 'You do not have access to that data.';
  if (code === 'unavailable') return 'You appear to be offline. Changes will sync when you reconnect.';
  if (code === 'storage/unauthorized') return 'You are not allowed to upload that file.';
  if (code === 'storage/canceled') return 'Upload cancelled.';
  if (code.startsWith('storage/')) return 'File upload failed. Try a smaller image (max 2 MB).';

  return fallback;
}

export class RealtimeError extends Error {
  constructor(message, { code = 'realtime/error', retryable = false } = {}) {
    super(message);
    this.name = 'RealtimeError';
    this.code = code;
    this.retryable = retryable;
  }
}
