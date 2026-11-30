import { createHash } from 'node:crypto';

/** Calendar day key (YYYY-MM-DD) in the given IANA timezone. */
export function dayKey(date = new Date(), timeZone = 'Asia/Kolkata') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Seconds a voice segment may be billed for. The segment can never be longer than the
 * configured maximum (plus grace) no matter what a client reports or how late cleanup runs.
 */
export function segmentSeconds(startedAtMs, nowMs, maxSessionSeconds, graceSeconds = 0) {
  if (!Number.isFinite(startedAtMs) || startedAtMs <= 0) return 0;
  const elapsed = Math.max(0, Math.round((nowMs - startedAtMs) / 1000));
  return Math.min(elapsed, maxSessionSeconds + graceSeconds);
}

export function clampInt(value, min, max) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function titleFromText(text, fallback = 'New conversation') {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return fallback;
  return clean.length > 60 ? `${clean.slice(0, 57)}...` : clean;
}

export function previewFromText(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > 140 ? `${clean.slice(0, 137)}...` : clean;
}

/** Stable, non-reversible user identifier for OpenAI abuse monitoring. */
export function safetyIdentifier(uid) {
  return createHash('sha256').update(`poeage:${uid}`).digest('hex');
}

export function parseEmailList(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}
