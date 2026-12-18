import { createHmac } from "node:crypto";
import { z } from "zod";

// El token de lectura de prospectos nunca se usa para publicar eventos.
export const hookSchema = z.object({
  url: z.string().trim().regex(/^https:\/\/(?:hooks|signal)\.openbot\.run\/v1\/webhooks\/[A-Za-z0-9_-]{8,256}$/),
  secret: z.string().trim().regex(/^whsec_[A-Za-z0-9+/]{43}=$/),
});
export type Hook = z.infer<typeof hookSchema>;
export const hookKey = (account: string) => "openbot-ig-hook-" + (process.env.VERCEL_ENV ?? "local") + "-" + account;
export const holdKey = (account: string, chat: string) => "ig-hold-" + account + "-" + chat;
export const hasIntervention = (tags: string[]) => tags.some(tag => tag.trim().toLowerCase() === "intervenir");

export const jobSchema = z.object({
  account: z.uuid(), owner: z.uuid(), chat: z.uuid(), episode: z.uuid(),
});
export type Job = z.infer<typeof jobSchema>;
export const holdSchema = z.object({
  // PostgREST devuelve timestamptz con +00:00. También hay pausas ya guardadas con ese formato.
  episode: z.uuid(), started: z.iso.datetime({ offset: true }), released: z.iso.datetime({ offset: true }).optional(),
  queued: z.boolean(), accepted: z.boolean(), linked: z.boolean(),
});
export type Hold = z.infer<typeof holdSchema>;

export function shouldPause(tags: string[], hold: Hold | null, inbound: string | null) {
  if (hasIntervention(tags)) return true;
  if (!hold) return false;
  // Una reactivación sólo habilita DMs posteriores, nunca el que motivó la pausa.
  return !hold.released || !inbound || !(Date.parse(inbound) > Date.parse(hold.released));
}

export function eventBody(chat: string | null, eventId: string, started: string) {
  const url = "https://smokia-center.vercel.app/leads/chats" + (chat ? "?c=" + z.uuid().parse(chat) : "?t=intervenir");
  return JSON.stringify({
    type: "instagram.intervenir",
    occurredAt: started,
    data: {
      id: eventId, test: !chat, url,
      text: (chat ? "Instagram · Intervención humana solicitada. El agente quedó en pausa."
        : "Prueba de ALTAB · Aviso de intervención. No se modificó ningún chat.") + "\n" + url,
    },
  });
}

export class DeliveryFailure extends Error {
  constructor(readonlyStatus: number, delay = 0) {
    super("OpenBot no confirmó la recepción.");
    this.status = readonlyStatus;
    this.delay = delay;
  }
  status: number;
  delay: number;
}

export async function notifyOpenBot(target: Hook, id: string, body: string, fetcher: typeof fetch = fetch) {
  const { url, secret } = hookSchema.parse(target);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", secret).update(timestamp + "." + id + "." + body).digest("hex");
  let response;
  try {
    response = await fetcher(url, {
      method: "POST", body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", "X-OpenBot-Delivery-Id": id,
        "X-OpenBot-Timestamp": timestamp, "X-OpenBot-Signature": "sha256=" + signature },
    });
  } catch {
    throw new DeliveryFailure(0);
  }
  if (response.status === 200 || response.status === 202) return;
  throw new DeliveryFailure(response.status, Number(response.headers.get("retry-after")) || 0);
}

export function retryDelivery(error: unknown, attempt: number) {
  if (error instanceof DeliveryFailure && [400, 401, 403, 404, 413, 415].includes(error.status)) {
    return { acknowledge: true as const };
  }
  const backoff = Math.min(1800, 10 * 2 ** Math.min(attempt, 8));
  return { afterSeconds: Math.min(86400, Math.max(backoff, error instanceof DeliveryFailure ? Math.ceil(error.delay) : 0)) };
}
