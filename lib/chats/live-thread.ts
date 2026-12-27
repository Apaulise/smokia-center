type Stamp = { id: string; occurred_at: string };

// Mantener un solapamiento para entregas desordenadas y DMs del mismo segundo.
export function liveCursor(messages: Stamp[]) {
  const recent = messages.slice(-24).filter(m => /^[0-9a-f-]{36}$/i.test(m.id) && Number.isFinite(Date.parse(m.occurred_at)));
  if (!recent.length) return null;
  const newest = Math.max(...recent.map(m => Date.parse(m.occurred_at)));
  const since = recent.length === 24 ? newest : newest - 5000;
  const ids = recent.filter(m => Date.parse(m.occurred_at) >= since).map(m => m.id);
  return { since: new Date(since).toISOString(), ids };
}

export function checkDelay(errors: number) {
  return Math.min(8000, 850 * 2 ** errors);
}
