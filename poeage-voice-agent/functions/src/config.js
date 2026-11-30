import { defineSecret, defineString, defineInt } from 'firebase-functions/params';

export const REGION = process.env.FUNCTIONS_REGION || 'us-central1';

// Secret: set with `firebase functions:secrets:set OPENAI_API_KEY` (never shipped to the browser).
export const OPENAI_API_KEY = defineSecret('OPENAI_API_KEY');

export const REALTIME_MODEL = defineString('OPENAI_REALTIME_MODEL', { default: 'gpt-realtime-2' });
export const TRANSCRIBE_MODEL = defineString('OPENAI_TRANSCRIBE_MODEL', { default: 'gpt-4o-mini-transcribe' });
export const TEXT_MODEL = defineString('OPENAI_TEXT_MODEL', { default: 'gpt-4o-mini' });

export const DAILY_VOICE_LIMIT_MINUTES = defineInt('DAILY_VOICE_LIMIT_MINUTES', { default: 60 });
export const MAX_SESSION_MINUTES = defineInt('MAX_SESSION_MINUTES', { default: 15 });
export const DAILY_TEXT_LIMIT = defineInt('DAILY_TEXT_LIMIT', { default: 200 });

// Comma separated list. Only addresses with a verified email are promoted to admin.
export const ADMIN_EMAILS = defineString('ADMIN_EMAILS', { default: '' });
// Day boundaries for quotas and analytics.
export const USAGE_TIMEZONE = defineString('USAGE_TIMEZONE', { default: 'Asia/Kolkata' });

// Overridable only so integration tests can point the backend at a local fake of the OpenAI API.
export const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';

export const LIMITS = Object.freeze({
  textMessageChars: 4000,
  maxTextTurnsPerConversation: 200,
  historyMessages: 20,
  minRemainingVoiceSeconds: 20,
  clientSecretTtlSeconds: 120,
  staleSessionGraceSeconds: 120,
});

export const VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar'];
export const LANGUAGES = ['auto', 'en', 'ta'];
