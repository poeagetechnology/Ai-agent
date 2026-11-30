import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanForSpeech, createSentenceChunker } from '../../src/lib/sentences.js';
import { candidateModels, GeminiError, streamGemini } from '../../src/lib/gemini.js';
import { buildOverview } from '../../src/lib/analytics.js';
import { mergeUsageRows } from '../../src/services/usageService.js';
import { buildInstructions, containsTamil } from '../../src/lib/instructions.js';
import { DEFAULT_AGENTS } from '../../src/lib/defaultAgents.js';
import { pickVoice } from '../../src/lib/speech.js';

function sseResponse(chunks, status = 200) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(status === 200 ? body : 'error body', { status });
}

const frame = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;

afterEach(() => vi.unstubAllGlobals());

describe('sentence chunker', () => {
  it('emits sentences as soon as they complete', () => {
    const chunker = createSentenceChunker();
    expect(chunker.push('Hello there, how are')).toEqual([]);
    expect(chunker.push(' you today? I am fine')).toEqual(['Hello there, how are you today?']);
    expect(chunker.push(' thanks. Bye')).toEqual(['I am fine thanks.']);
    expect(chunker.flush()).toEqual(['Bye']);
  });

  it('does not split decimals and waits for a growing full stop', () => {
    const chunker = createSentenceChunker();
    expect(chunker.push('The value is 3.5 percent today.')).toEqual([]);
    expect(chunker.push(' Next')).toEqual(['The value is 3.5 percent today.']);
  });

  it('handles Tamil sentences and the danda', () => {
    const chunker = createSentenceChunker();
    const out = [...chunker.push('வணக்கம், நான் உங்கள் உதவியாளர். இன்று எப்படி இருக்கிறீர்கள்? '), ...chunker.flush()];
    expect(out).toEqual(['வணக்கம், நான் உங்கள் உதவியாளர்.', 'இன்று எப்படி இருக்கிறீர்கள்?']);
  });

  it('merges very short sentences and splits very long ones', () => {
    const chunker = createSentenceChunker();
    expect(chunker.push('Hi. How are you doing this fine day? ')).toEqual(['Hi. How are you doing this fine day?']);
    const long = `${'word '.repeat(60)}end`;
    const parts = createSentenceChunker().push(long);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts[0].length).toBeLessThanOrEqual(141);
  });

  it('cleans markdown for speech', () => {
    expect(cleanForSpeech('**Bold** and `code` and [link](http://x.com) 😀 # head')).toBe('Bold and code and link head');
  });
});

describe('streamGemini', () => {
  it('assembles streamed deltas split across network chunks', async () => {
    const payload = frame('Hel') + frame('lo');
    const cut = Math.floor(payload.length / 2);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse([payload.slice(0, cut), payload.slice(cut), 'data: [DONE]\n\n'])));
    const seen = [];
    const result = await streamGemini({ apiKey: 'k', models: ['m1'], messages: [], onText: (d) => seen.push(d) });
    expect(result).toEqual({ text: 'Hello', model: 'm1' });
    expect(seen.join('')).toBe('Hello');
    const [url, init] = fetch.mock.calls[0];
    expect(url).toContain('generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer k');
    expect(JSON.parse(init.body)).toMatchObject({ model: 'm1', stream: true });
  });

  it('falls back to the next model when one is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(sseResponse([], 404)).mockResolvedValueOnce(sseResponse([frame('ok')])));
    const result = await streamGemini({ apiKey: 'k', models: ['gone', 'works'], messages: [] });
    expect(result.model).toBe('works');
  });

  it('maps errors to friendly codes', async () => {
    const expectCode = async (status, code) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse([], status)));
      await expect(streamGemini({ apiKey: 'k', models: ['m'], messages: [] })).rejects.toMatchObject({ code });
    };
    await expectCode(401, 'gemini/invalid-key');
    await expectCode(429, 'gemini/rate-limit');
    await expectCode(503, 'gemini/unavailable');
    await expect(streamGemini({ apiKey: '', models: ['m'], messages: [] })).rejects.toBeInstanceOf(GeminiError);
  });

  it('reports network failures and empty replies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(streamGemini({ apiKey: 'k', models: ['m'], messages: [] })).rejects.toMatchObject({ code: 'gemini/network' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse(['data: [DONE]\n\n'])));
    await expect(streamGemini({ apiKey: 'k', models: ['m'], messages: [] })).rejects.toMatchObject({ code: 'gemini/empty' });
  });

  it('deduplicates the candidate model list', () => {
    expect(candidateModels('a', ['a', 'b'])).toEqual(['a', 'b']);
    expect(candidateModels('', ['b'])).toEqual(['b']);
  });
});

describe('usage and analytics', () => {
  it('merges OpenAI and free usage per user and day', () => {
    const merged = mergeUsageRows(
      [{ uid: 'a', date: '2026-01-01', voiceSeconds: 60, inputTokens: 5 }],
      [{ uid: 'a', date: '2026-01-01', voiceSeconds: 30, textMessages: 2 }, { uid: 'b', date: '2026-01-01', voiceSeconds: 10 }],
    );
    expect(merged).toHaveLength(2);
    expect(merged.find((row) => row.uid === 'a')).toMatchObject({ voiceSeconds: 90, textMessages: 2, inputTokens: 5 });
  });

  it('builds overview series with distinct active users', () => {
    const days = ['2026-01-01', '2026-01-02'];
    const overview = buildOverview(
      [
        { uid: 'a', date: '2026-01-01', voiceSeconds: 120 },
        { uid: 'a', date: '2026-01-02', textMessages: 1 },
        { uid: 'b', date: '2026-01-02', voiceSeconds: 60, voiceSessions: 1 },
        { uid: 'c', date: '2026-01-02' },
        { uid: 'd', date: '2025-12-01', voiceSeconds: 999 },
      ],
      days,
    );
    expect(overview.minutes.map((d) => d.value)).toEqual([2, 1]);
    expect(overview.activeUsers.map((d) => d.value)).toEqual([1, 2]);
    expect(overview.week).toMatchObject({ voiceSeconds: 180, sessions: 1, textMessages: 1 });
  });
});

describe('agents and voices', () => {
  it('ships built-in agents and builds spoken instructions', () => {
    expect(DEFAULT_AGENTS.every((agent) => agent.builtin && agent.ownerId === null)).toBe(true);
    const text = buildInstructions(DEFAULT_AGENTS[1], { spoken: true, userName: 'Priya' });
    expect(text).toContain('தமிழ்');
    expect(text).toContain('never use markdown');
    expect(buildInstructions(DEFAULT_AGENTS[0], { spoken: false })).toContain('text chat');
    expect(containsTamil('வணக்கம்')).toBe(true);
    expect(containsTamil('hello')).toBe(false);
  });

  it('picks the best matching voice', () => {
    const voices = [{ name: 'A', lang: 'en-US' }, { name: 'B', lang: 'en-IN' }, { name: 'C', lang: 'ta-IN' }];
    expect(pickVoice(voices, 'en', '').name).toBe('B');
    expect(pickVoice(voices, 'ta', '').name).toBe('C');
    expect(pickVoice(voices, 'en', 'A').name).toBe('A');
    expect(pickVoice([{ name: 'A', lang: 'en-US' }], 'ta', '')).toBeNull();
  });
});
