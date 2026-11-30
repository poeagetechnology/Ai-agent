/** Removes markdown and symbols that sound wrong when read aloud. */
export function cleanForSpeech(text) {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#>~|]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const TERMINATORS = '.!?\u0964\u2026';
const CLOSERS = '"\')]';
const MIN_SENTENCE = 12;
const SOFT_LIMIT = 140;

/** Returns the exclusive end index of the first speakable sentence in `buffer`, or -1. */
function findBoundary(buffer, final) {
  for (let i = 0; i < buffer.length; i += 1) {
    const ch = buffer[i];
    if (ch === '\n') {
      if (buffer.slice(0, i).trim().length >= MIN_SENTENCE) return i + 1;
      continue;
    }
    if (!TERMINATORS.includes(ch)) continue;

    let end = i + 1;
    while (end < buffer.length && (TERMINATORS.includes(buffer[end]) || CLOSERS.includes(buffer[end]))) end += 1;

    const next = buffer[end];
    const atEnd = end >= buffer.length;
    // "3.5" or "e.g.x" are not boundaries; a trailing "." may still be growing, so wait for more text.
    const closes = atEnd ? final || ch !== '.' : /\s/.test(next);
    if (closes && buffer.slice(0, end).trim().length >= MIN_SENTENCE) return end;
  }

  if (buffer.length > SOFT_LIMIT) {
    const comma = buffer.lastIndexOf(',', SOFT_LIMIT);
    return comma > 40 ? comma + 1 : buffer.lastIndexOf(' ', SOFT_LIMIT);
  }
  return -1;
}

/**
 * Splits a token stream into speakable sentences so speech can start before the reply is complete.
 * Tamil ends sentences with "." too, so the same rules apply.
 */
export function createSentenceChunker() {
  let buffer = '';

  const drain = (final) => {
    const out = [];
    for (;;) {
      const end = findBoundary(buffer, final);
      if (end <= 0) break;
      const sentence = cleanForSpeech(buffer.slice(0, end));
      buffer = buffer.slice(end);
      if (sentence) out.push(sentence);
    }
    if (final) {
      const rest = cleanForSpeech(buffer);
      buffer = '';
      if (rest) out.push(rest);
    }
    return out;
  };

  return {
    push(text) {
      buffer += text;
      return drain(false);
    },
    flush() {
      return drain(true);
    },
  };
}
