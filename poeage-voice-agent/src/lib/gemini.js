// Overridable so tests and demos can point at a local fake Gemini server.
const ENDPOINT = import.meta.env.VITE_GEMINI_ENDPOINT || 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';

export class GeminiError extends Error {
  constructor(message, { code = 'gemini/error', status = 0 } = {}) {
    super(message);
    this.name = 'GeminiError';
    this.code = code;
    this.status = status;
  }
}

function mapHttpError(status, body) {
  const detail = String(body || '').slice(0, 300);
  if (status === 400 && /api key|API_KEY/i.test(detail)) {
    return new GeminiError('The Gemini API key is not valid. Check it in Settings.', { code: 'gemini/invalid-key', status });
  }
  if (status === 401 || status === 403) {
    return new GeminiError('The Gemini API key was rejected. Check it in Settings or create a new free key.', { code: 'gemini/invalid-key', status });
  }
  if (status === 404) return new GeminiError('That Gemini model is not available for your key.', { code: 'gemini/model', status });
  if (status === 429) {
    return new GeminiError('The free Gemini quota is used up for the moment. Wait a minute and try again.', { code: 'gemini/rate-limit', status });
  }
  if (status >= 500) return new GeminiError('Gemini is temporarily unavailable. Please try again.', { code: 'gemini/unavailable', status });
  return new GeminiError(`Gemini rejected the request (${status}).`, { code: 'gemini/bad-request', status });
}

async function streamOnce({ apiKey, model, messages, signal, onText }) {
  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, stream: true }),
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new GeminiError('Could not reach Gemini. Check your internet connection.', { code: 'gemini/network' });
  }

  if (!response.ok) throw mapHttpError(response.status, await response.text().catch(() => ''));

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const delta = JSON.parse(payload).choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta) {
          full += delta;
          onText?.(delta);
        }
      } catch {
        /* ignore keep-alive or partial frames */
      }
    }
  }
  return full;
}

/**
 * Streams a reply from Gemini's free tier through its OpenAI-compatible endpoint.
 * Tries each candidate model in order when a model is unavailable (404).
 * Returns { text, model }.
 */
export async function streamGemini({ apiKey, models, messages, signal, onText }) {
  if (!apiKey) throw new GeminiError('Add your free Gemini API key in Settings first.', { code: 'gemini/no-key' });
  let lastError;
  for (const model of models) {
    try {
      const text = await streamOnce({ apiKey, model, messages, signal, onText });
      if (!text.trim()) throw new GeminiError('Gemini returned an empty reply. Please try again.', { code: 'gemini/empty' });
      return { text, model };
    } catch (error) {
      lastError = error;
      if (error?.code !== 'gemini/model') throw error;
    }
  }
  throw lastError;
}

export function candidateModels(preferred, defaults) {
  return [preferred, ...defaults].filter((model, index, all) => model && all.indexOf(model) === index);
}

export const estimateTokens = (text) => Math.ceil(String(text || '').length / 4);
