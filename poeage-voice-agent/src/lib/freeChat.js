import { buildInstructions } from './instructions.js';
import { candidateModels, estimateTokens, GeminiError, streamGemini } from './gemini.js';
import { GEMINI_MODELS, getFreeSettings } from './freeSettings.js';
import { addFreeMessage, createFreeConversation, recordFreeUsage } from '../services/freeService.js';

const MAX_HISTORY = 24;

/**
 * Text chat on the free engine: streams a Gemini reply, then saves both turns. Nothing is stored
 * when the reply fails, so the user can retry without duplicate messages.
 */
export async function sendFreeMessage({ uid, email, userName, agent, language, conversationId, history, text, onToken }) {
  const settings = getFreeSettings();
  if (!settings.geminiKey.trim()) throw new GeminiError('Add your free Gemini API key first.', { code: 'gemini/no-key' });
  if (!agent) throw new Error('Choose an agent first.');

  const messages = [
    { role: 'system', content: buildInstructions(agent, { language, userName, spoken: false }) },
    ...history.slice(-MAX_HISTORY).map((message) => ({ role: message.role, content: message.text })),
    { role: 'user', content: text },
  ];

  let reply = '';
  const result = await streamGemini({
    apiKey: settings.geminiKey,
    models: candidateModels(settings.geminiModel, GEMINI_MODELS),
    messages,
    onText: (delta) => {
      reply += delta;
      onToken?.(reply);
    },
  });

  const id = conversationId || (await createFreeConversation({ uid, email, agent, mode: 'text', language }));
  const lastSeq = history.reduce((max, message) => Math.max(max, message.seq || 0), 0);
  const userSeq = Math.max(lastSeq + 1, Date.now());
  const inputTokens = estimateTokens(messages.map((m) => m.content).join(' '));
  const outputTokens = estimateTokens(result.text);

  await addFreeMessage(id, uid, { role: 'user', text, seq: userSeq, source: 'text' }, { title: conversationId ? undefined : text, tokens: inputTokens });
  await addFreeMessage(id, uid, { role: 'assistant', text: result.text.trim(), seq: userSeq + 1, source: 'text' }, { tokens: outputTokens });
  await recordFreeUsage(uid, { textMessages: 1, inputTokens, outputTokens }).catch(() => {});
  return { conversationId: id, reply: result.text };
}
