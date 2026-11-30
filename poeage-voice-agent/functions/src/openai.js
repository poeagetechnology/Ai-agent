import { logger } from 'firebase-functions/logger';
import { HttpsError } from 'firebase-functions/https';
import { OPENAI_BASE_URL } from './config.js';

async function openAiFetch(path, { apiKey, body, safetyId, timeoutMs = 20000 }) {
  let response;
  try {
    response = await fetch(`${OPENAI_BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(safetyId ? { 'OpenAI-Safety-Identifier': safetyId } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    logger.error('OpenAI request failed', { path, name: error?.name, message: error?.message });
    throw new HttpsError('unavailable', 'The AI service is unreachable. Please try again.');
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    logger.error('OpenAI returned an error', { path, status: response.status, detail: detail.slice(0, 500) });
    if (response.status === 429) {
      throw new HttpsError('resource-exhausted', 'The AI service is busy or over quota. Please try again shortly.');
    }
    if (response.status === 401 || response.status === 403) {
      throw new HttpsError('failed-precondition', 'The AI service is not configured correctly. Contact the administrator.');
    }
    throw new HttpsError('unavailable', 'The AI service returned an error. Please try again.');
  }

  return response.json();
}

/** Mints a short-lived Realtime client secret that is safe to hand to the browser. */
export async function createRealtimeClientSecret({ apiKey, session, ttlSeconds, safetyId }) {
  const data = await openAiFetch('/realtime/client_secrets', {
    apiKey,
    safetyId,
    body: {
      expires_after: { anchor: 'created_at', seconds: ttlSeconds },
      session,
    },
  });

  if (typeof data?.value !== 'string' || !data.value) {
    logger.error('OpenAI client secret response was malformed');
    throw new HttpsError('internal', 'Could not create a voice session.');
  }
  return { value: data.value, expiresAt: data.expires_at ?? null };
}

export async function createChatCompletion({ apiKey, model, messages, safetyId }) {
  const data = await openAiFetch('/chat/completions', {
    apiKey,
    safetyId,
    timeoutMs: 45000,
    body: { model, messages, max_completion_tokens: 700 },
  });

  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    throw new HttpsError('internal', 'The assistant returned an empty reply.');
  }
  return {
    text: text.trim(),
    inputTokens: data.usage?.prompt_tokens ?? 0,
    outputTokens: data.usage?.completion_tokens ?? 0,
  };
}

export function buildRealtimeSession({ model, transcribeModel, instructions, voice, language }) {
  return {
    type: 'realtime',
    model,
    instructions,
    audio: {
      input: {
        noise_reduction: { type: 'near_field' },
        transcription: {
          model: transcribeModel,
          ...(language === 'en' || language === 'ta' ? { language } : {}),
        },
        turn_detection: {
          type: 'server_vad',
          threshold: 0.5,
          prefix_padding_ms: 300,
          silence_duration_ms: 650,
          create_response: true,
          interrupt_response: true,
        },
      },
      output: { voice },
    },
  };
}
