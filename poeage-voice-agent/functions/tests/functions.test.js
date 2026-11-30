import { describe, expect, it } from 'vitest';
import { clampInt, dayKey, parseEmailList, previewFromText, safetyIdentifier, segmentSeconds, titleFromText } from '../src/utils.js';
import { buildInstructions, DEFAULT_AGENTS, isValidVoice } from '../src/agents.js';
import { buildRealtimeSession } from '../src/openai.js';

describe('utils', () => {
  it('computes the calendar day in the configured timezone', () => {
    const instant = new Date('2026-01-01T20:00:00Z');
    expect(dayKey(instant, 'UTC')).toBe('2026-01-01');
    expect(dayKey(instant, 'Asia/Kolkata')).toBe('2026-01-02');
  });

  it('never bills a segment beyond the session cap plus grace', () => {
    const start = 1_000_000;
    expect(segmentSeconds(start, start + 60_000, 900, 120)).toBe(60);
    expect(segmentSeconds(start, start + 10 * 3600_000, 900, 120)).toBe(1020);
    expect(segmentSeconds(start, start - 5000, 900)).toBe(0);
    expect(segmentSeconds(NaN, start, 900)).toBe(0);
  });

  it('clamps untrusted integers', () => {
    expect(clampInt(-5, 0, 10)).toBe(0);
    expect(clampInt(99, 0, 10)).toBe(10);
    expect(clampInt('abc', 0, 10)).toBe(0);
    expect(clampInt(4.6, 0, 10)).toBe(5);
  });

  it('creates titles, previews and safety ids', () => {
    expect(titleFromText('   ')).toBe('New conversation');
    expect(titleFromText('a'.repeat(100))).toHaveLength(60);
    expect(previewFromText('x'.repeat(200))).toHaveLength(140);
    expect(safetyIdentifier('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(safetyIdentifier('abc')).not.toContain('abc');
  });

  it('parses admin email lists', () => {
    expect(parseEmailList(' A@x.com, ,b@y.com ')).toEqual(['a@x.com', 'b@y.com']);
    expect(parseEmailList('')).toEqual([]);
  });
});

describe('agent instructions', () => {
  const agent = DEFAULT_AGENTS[0];

  it('ships valid built-in agents', () => {
    expect(DEFAULT_AGENTS.length).toBeGreaterThan(2);
    for (const item of DEFAULT_AGENTS) {
      expect(isValidVoice(item.voice)).toBe(true);
      expect(['auto', 'en', 'ta']).toContain(item.language);
    }
  });

  it('includes role, language policy and guardrails', () => {
    const text = buildInstructions({ ...agent, language: 'ta' });
    expect(text).toContain('# Role');
    expect(text).toContain('தமிழ்');
    expect(text).toContain('Never claim to be human');
  });

  it('lets the request language override the agent default', () => {
    expect(buildInstructions({ ...agent, language: 'ta' }, { language: 'en' })).toContain('only in English');
  });

  it('adds earlier turns when resuming', () => {
    const text = buildInstructions(agent, { history: [{ role: 'user', text: 'hello' }, { role: 'assistant', text: 'hi there' }] });
    expect(text).toContain('User: hello');
    expect(text).toContain('Assistant: hi there');
  });
});

describe('realtime session config', () => {
  it('requests server VAD with interruptions and transcription', () => {
    const session = buildRealtimeSession({
      model: 'gpt-realtime-2',
      transcribeModel: 'gpt-4o-mini-transcribe',
      instructions: 'x',
      voice: 'marin',
      language: 'ta',
    });
    expect(session.type).toBe('realtime');
    expect(session.audio.output.voice).toBe('marin');
    expect(session.audio.input.turn_detection.interrupt_response).toBe(true);
    expect(session.audio.input.transcription.language).toBe('ta');
    const auto = buildRealtimeSession({ model: 'm', transcribeModel: 't', instructions: '', voice: 'marin', language: 'auto' });
    expect(auto.audio.input.transcription.language).toBeUndefined();
  });
});
