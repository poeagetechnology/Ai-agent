import { describe, expect, it } from 'vitest';
import { dayKey, formatDuration, formatMinutes, formatRelative, initials, lastDayKeys, transcriptToText } from '../../src/lib/format.js';
import { friendlyError } from '../../src/lib/errors.js';

describe('format helpers', () => {
  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(75)).toBe('1:15');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatDuration(-3)).toBe('0:00');
  });

  it('formats minutes', () => {
    expect(formatMinutes(30)).toBe('30s');
    expect(formatMinutes(90)).toBe('1.5 min');
    expect(formatMinutes(1200)).toBe('20 min');
  });

  it('builds day keys in the usage timezone', () => {
    const instant = new Date('2026-01-01T20:00:00Z');
    expect(dayKey(instant, 'Asia/Kolkata')).toBe('2026-01-02');
    const keys = lastDayKeys(3, 'UTC', instant);
    expect(keys).toEqual(['2025-12-30', '2025-12-31', '2026-01-01']);
  });

  it('formats relative times and initials', () => {
    const now = Date.now();
    expect(formatRelative(new Date(now - 5000), now)).toBe('just now');
    expect(formatRelative(new Date(now - 5 * 60000), now)).toBe('5 min ago');
    expect(initials('Priya Raman')).toBe('PR');
    expect(initials('')).toBe('?');
  });

  it('exports transcripts', () => {
    const text = transcriptToText([{ role: 'user', text: 'Hi' }, { role: 'assistant', text: 'Hello' }], 'Demo');
    expect(text).toBe('Demo\n\nYou: Hi\n\nAssistant: Hello\n');
  });
});

describe('friendlyError', () => {
  it('maps auth, media and function errors', () => {
    expect(friendlyError({ code: 'auth/invalid-credential' })).toMatch(/Incorrect email or password/);
    expect(friendlyError({ name: 'NotAllowedError' })).toMatch(/Microphone access was blocked/);
    expect(friendlyError({ code: 'functions/resource-exhausted', message: 'Daily limit reached' })).toBe('Daily limit reached');
    expect(friendlyError({ code: 'functions/internal', message: 'internal' })).toMatch(/our side/);
    expect(friendlyError(new Error('secret stack detail'))).toMatch(/Something went wrong/);
  });
});
