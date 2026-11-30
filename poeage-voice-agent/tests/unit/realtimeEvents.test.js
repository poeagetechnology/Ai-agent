import { describe, expect, it } from 'vitest';
import { createTranscriptState, reduceRealtimeEvent } from '../../src/lib/realtimeEvents.js';

const run = (events, now = 1000) => {
  let state = createTranscriptState();
  const finalized = [];
  let error;
  for (const event of events) {
    const result = reduceRealtimeEvent(state, event, now);
    state = result.state;
    finalized.push(...result.finalized);
    error = result.error ?? error;
  }
  return { state, finalized, error };
};

describe('reduceRealtimeEvent', () => {
  it('keeps user turns before the assistant reply even if transcription finishes late', () => {
    const { state, finalized } = run([
      { type: 'conversation.item.added', item: { id: 'u1', type: 'message', role: 'user' } },
      { type: 'conversation.item.added', item: { id: 'a1', type: 'message', role: 'assistant' } },
      { type: 'response.output_audio_transcript.delta', item_id: 'a1', delta: 'Hello ' },
      { type: 'response.output_audio_transcript.delta', item_id: 'a1', delta: 'there' },
      { type: 'response.output_audio_transcript.done', item_id: 'a1', transcript: 'Hello there' },
      { type: 'conversation.item.input_audio_transcription.completed', item_id: 'u1', transcript: ' வணக்கம் ' },
    ]);

    expect(state.items.map((item) => [item.role, item.text])).toEqual([
      ['user', 'வணக்கம்'],
      ['assistant', 'Hello there'],
    ]);
    expect(finalized.map((item) => item.id)).toEqual(['a1', 'u1']);
    expect(state.items[0].seq).toBeLessThan(state.items[1].seq);
  });

  it('streams assistant text and finalises exactly once', () => {
    const { state, finalized } = run([
      { type: 'response.output_audio_transcript.delta', item_id: 'a1', delta: 'Hi' },
      { type: 'response.output_audio_transcript.done', item_id: 'a1', transcript: 'Hi!' },
      { type: 'response.done', response: { status: 'completed' } },
    ]);
    expect(state.items).toHaveLength(1);
    expect(state.items[0]).toMatchObject({ text: 'Hi!', status: 'final' });
    expect(finalized).toHaveLength(1);
  });

  it('keeps the spoken part of an interrupted response', () => {
    const { state, finalized } = run([
      { type: 'response.output_audio_transcript.delta', item_id: 'a1', delta: 'Let me explain' },
      { type: 'input_audio_buffer.speech_started' },
      { type: 'response.done', response: { status: 'cancelled' } },
    ]);
    expect(state.userSpeaking).toBe(true);
    expect(state.assistantSpeaking).toBe(false);
    expect(finalized[0]).toMatchObject({ id: 'a1', text: 'Let me explain' });
  });

  it('drops empty or failed transcriptions', () => {
    const { state, finalized } = run([
      { type: 'conversation.item.added', item: { id: 'u1', type: 'message', role: 'user' } },
      { type: 'conversation.item.input_audio_transcription.completed', item_id: 'u1', transcript: '   ' },
      { type: 'conversation.item.added', item: { id: 'u2', type: 'message', role: 'user' } },
      { type: 'conversation.item.input_audio_transcription.failed', item_id: 'u2' },
    ]);
    expect(state.items).toHaveLength(0);
    expect(finalized).toHaveLength(0);
  });

  it('accumulates token usage across responses', () => {
    const { state } = run([
      { type: 'response.done', response: { usage: { input_tokens: 10, output_tokens: 5 } } },
      { type: 'response.done', response: { usage: { input_tokens: 7, output_tokens: 3 } } },
    ]);
    expect(state.usage).toEqual({ inputTokens: 17, outputTokens: 8 });
  });

  it('surfaces server errors and keeps seq strictly increasing', () => {
    const { state, error } = run([
      { type: 'conversation.item.added', item: { id: 'a', type: 'message', role: 'user' } },
      { type: 'conversation.item.added', item: { id: 'b', type: 'message', role: 'assistant' } },
      { type: 'error', error: { code: 'server_error', message: 'boom' } },
    ]);
    expect(error).toEqual({ code: 'server_error', message: 'boom' });
    expect(state.items[1].seq).toBeGreaterThan(state.items[0].seq);
  });
});
