/**
 * Builds the admin overview from per-user daily usage rows (merged OpenAI + free usage).
 * @param {Array<{uid:string,date:string,voiceSeconds?:number}>} rows
 * @param {string[]} days ordered YYYY-MM-DD keys to chart (oldest first)
 */
export function buildOverview(rows, days) {
  const inWindow = new Set(days);
  const perDay = new Map(days.map((day) => [day, { voiceSeconds: 0, voiceSessions: 0, textMessages: 0, tokens: 0, users: new Set() }]));

  for (const row of rows) {
    if (!inWindow.has(row.date)) continue;
    const bucket = perDay.get(row.date);
    bucket.voiceSeconds += row.voiceSeconds || 0;
    bucket.voiceSessions += row.voiceSessions || 0;
    bucket.textMessages += row.textMessages || 0;
    bucket.tokens += (row.inputTokens || 0) + (row.outputTokens || 0);
    if (row.uid && ((row.voiceSeconds || 0) > 0 || (row.textMessages || 0) > 0 || (row.voiceSessions || 0) > 0)) bucket.users.add(row.uid);
  }

  const series = (pick) => days.map((day) => ({ label: day, short: day.slice(5), value: pick(perDay.get(day)) }));
  const sum = (slice, pick) => slice.reduce((total, day) => total + pick(perDay.get(day)), 0);
  const week = days.slice(-7);

  return {
    minutes: series((d) => Math.round((d.voiceSeconds / 60) * 10) / 10),
    activeUsers: series((d) => d.users.size),
    week: {
      voiceSeconds: sum(week, (d) => d.voiceSeconds),
      sessions: sum(week, (d) => d.voiceSessions),
      textMessages: sum(week, (d) => d.textMessages),
      tokens: sum(week, (d) => d.tokens),
    },
    window: {
      voiceSeconds: sum(days, (d) => d.voiceSeconds),
      textMessages: sum(days, (d) => d.textMessages),
    },
  };
}
