export function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatMinutes(totalSeconds) {
  const minutes = (Number(totalSeconds) || 0) / 60;
  if (minutes < 1) return `${Math.round(minutes * 60)}s`;
  return minutes < 10 ? `${minutes.toFixed(1)} min` : `${Math.round(minutes)} min`;
}

export function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value) {
  const date = toDate(value);
  if (!date) return '-';
  return date.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function formatRelative(value, now = Date.now()) {
  const date = toDate(value);
  if (!date) return '';
  const diff = Math.round((now - date.getTime()) / 1000);
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  if (diff < 7 * 86400) return `${Math.round(diff / 86400)} d ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function formatNumber(value) {
  return new Intl.NumberFormat().format(Math.round(Number(value) || 0));
}

/** YYYY-MM-DD in a given timezone (matches the key format used by Cloud Functions). */
export function dayKey(date = new Date(), timeZone = 'Asia/Kolkata') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** The last `count` day keys ending today, oldest first. */
export function lastDayKeys(count, timeZone, now = new Date()) {
  const keys = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    keys.push(dayKey(new Date(now.getTime() - i * 86400000), timeZone));
  }
  return keys;
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() || '').join('') || '?';
}

export function transcriptToText(messages, title = 'Conversation') {
  const lines = messages.map((message) => `${message.role === 'assistant' ? 'Assistant' : 'You'}: ${message.text}`);
  return `${title}\n\n${lines.join('\n\n')}\n`;
}
