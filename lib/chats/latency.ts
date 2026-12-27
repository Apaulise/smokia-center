export const LIVE_POLL_MS = 20_000;
export const RECOVERY_POLL_MS = 10_000;
export type Connection = "connecting" | "live" | "recovering" | "offline";

export function pollDelay(state: Connection) {
  if (state === "offline") return null;
  return state === "live" ? LIVE_POLL_MS : RECOVERY_POLL_MS;
}

export const metricNames = {
  incoming: "Instagram → pantalla",
  upstream: "Instagram → webhook",
  persist: "Webhook → base del CRM",
  storage: "Instagram → base del CRM",
  render: "Base del CRM → pantalla",
  send: "Enviar → confirmación del CRM",
  provider: "Solicitud a Zernio",
  delivery: "Enviar → aviso de entrega",
  read: "Enviar → aviso de lectura",
  failure: "Enviar → error",
  thread: "Carga del chat",
} as const;
export type Metric = keyof typeof metricNames;
export type Samples = Partial<Record<Metric, number[]>>;

export function appendSample(history: Samples, key: Metric, ms: number): Samples {
  if (!Number.isFinite(ms) || ms < 0) return history;
  return { ...history, [key]: [...(history[key] ?? []).slice(-99), Math.round(ms)] };
}

export function summarize(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return {
    last: values[values.length - 1],
    median: sorted[Math.ceil(values.length * 0.5) - 1],
    p95: sorted[Math.ceil(values.length * 0.95) - 1],
  };
}

// Estimar el desfase del reloj sin incluir el tiempo que tarda la consulta a Supabase.
// Conservar la muestra con menos tránsito para reducir el efecto de la asimetría de red.
export type ClockSample = { offset: number; transit: number };
export function calibrateClock(previous: ClockSample | null, start: number, end: number, received: number, sent: number) {
  const transit = end - start - (sent - received);
  if (![start, end, received, sent].every(Number.isFinite) || received <= 0 || sent < received ||
      transit < 0 || transit > 2000) return previous;
  const offset = ((received - start) + (sent - end)) / 2;
  if (previous && previous.transit <= transit && Math.abs(previous.offset - offset) < 1000) return previous;
  return { offset, transit };
}

// Sólo mensajes nuevos durante la observación. No contar historial, resync tras
// cambiar de pestaña ni relojes incoherentes como demoras de red.
export function incomingTimes(sent: number, stored: number, painted: number, visibleSince: number) {
  if (![sent, stored, painted, visibleSince].every(Number.isFinite) ||
      sent < visibleSince || stored < sent || painted < stored) return null;
  return { storage: stored - sent, render: painted - stored, incoming: painted - sent };
}
