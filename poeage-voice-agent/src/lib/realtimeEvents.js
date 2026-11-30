/**
 * Pure state machine that turns OpenAI Realtime server events into transcript items.
 * Kept free of React/Firebase so it is easy to unit test.
 *
 * item: { id, role: 'user'|'assistant', text, status: 'pending'|'streaming'|'final', seq }
 */

export function createTranscriptState() {
  return {
    items: [],
    userSpeaking: false,
    assistantSpeaking: false,
    usage: { inputTokens: 0, outputTokens: 0 },
    lastSeq: 0,
  };
}

function nextSeq(state, now) {
  // Monotonic and comparable across reconnects and devices.
  const seq = Math.max(state.lastSeq + 1, now);
  return seq;
}

function ensureItem(state, id, role, now) {
  const existing = state.items.find((item) => item.id === id);
  if (existing) return { state, item: existing };
  const seq = nextSeq(state, now);
  const item = { id, role, text: '', status: 'pending', seq };
  return { state: { ...state, items: [...state.items, item], lastSeq: seq }, item };
}

function updateItem(state, id, patch) {
  return { ...state, items: state.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) };
}

function removeItem(state, id) {
  return { ...state, items: state.items.filter((item) => item.id !== id) };
}

/**
 * @returns {{ state: object, finalized: object[], error?: { code: string, message: string } }}
 */
export function reduceRealtimeEvent(state, event, now = Date.now()) {
  const finalized = [];
  let next = state;

  switch (event?.type) {
    case 'input_audio_buffer.speech_started':
      next = { ...next, userSpeaking: true, assistantSpeaking: false };
      break;

    case 'input_audio_buffer.speech_stopped':
      next = { ...next, userSpeaking: false };
      break;

    case 'conversation.item.added':
    case 'conversation.item.created': {
      const item = event.item;
      if (item?.type === 'message' && (item.role === 'user' || item.role === 'assistant') && item.id) {
        next = ensureItem(next, item.id, item.role, now).state;
      }
      break;
    }

    case 'conversation.item.input_audio_transcription.completed': {
      const text = String(event.transcript ?? '').trim();
      const ensured = ensureItem(next, event.item_id, 'user', now);
      next = ensured.state;
      if (!text) {
        next = removeItem(next, event.item_id);
        break;
      }
      next = updateItem(next, event.item_id, { text, status: 'final' });
      finalized.push(next.items.find((item) => item.id === event.item_id));
      break;
    }

    case 'conversation.item.input_audio_transcription.failed':
      next = removeItem(next, event.item_id);
      break;

    case 'response.output_audio_transcript.delta': {
      const ensured = ensureItem(next, event.item_id, 'assistant', now);
      next = ensured.state;
      next = updateItem(next, event.item_id, { text: ensured.item.text + (event.delta ?? ''), status: 'streaming' });
      next = { ...next, assistantSpeaking: true };
      break;
    }

    case 'response.output_audio_transcript.done': {
      const text = String(event.transcript ?? '').trim();
      const ensured = ensureItem(next, event.item_id, 'assistant', now);
      next = ensured.state;
      if (!text) {
        next = removeItem(next, event.item_id);
        break;
      }
      if (ensured.item.status !== 'final') {
        next = updateItem(next, event.item_id, { text, status: 'final' });
        finalized.push(next.items.find((item) => item.id === event.item_id));
      }
      break;
    }

    case 'output_audio_buffer.started':
      next = { ...next, assistantSpeaking: true };
      break;

    case 'output_audio_buffer.stopped':
    case 'output_audio_buffer.cleared':
      next = { ...next, assistantSpeaking: false };
      break;

    case 'response.done': {
      const usage = event.response?.usage;
      if (usage) {
        next = {
          ...next,
          usage: {
            inputTokens: next.usage.inputTokens + (usage.input_tokens || 0),
            outputTokens: next.usage.outputTokens + (usage.output_tokens || 0),
          },
        };
      }
      // A cancelled (interrupted) response never gets a "done" transcript; keep what was spoken.
      for (const item of next.items) {
        if (item.role === 'assistant' && item.status === 'streaming') {
          if (item.text.trim()) {
            next = updateItem(next, item.id, { status: 'final' });
            finalized.push(next.items.find((entry) => entry.id === item.id));
          } else {
            next = removeItem(next, item.id);
          }
        }
      }
      break;
    }

    case 'error':
      return {
        state: next,
        finalized,
        error: { code: event.error?.code || event.error?.type || 'error', message: event.error?.message || 'Voice service error' },
      };

    default:
      break;
  }

  return { state: next, finalized };
}
