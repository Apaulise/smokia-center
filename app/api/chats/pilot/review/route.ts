import { z } from "zod";

import { isAllowedEmail } from "@/lib/auth/allowlist";
import { reviewPilotInstagramChat } from "@/lib/chats/assistant-review";
import { sameMessageDate } from "@/lib/chats/attention";
import { isChatPilot, pilotContextGap, pilotRevision, pilotTrialCanReview, pilotTrialChatIds, type PilotReview } from "@/lib/chats/pilot";
import { getPilotConnection, pilotConversations, readPilotMessages, readPilotResource } from "@/lib/chats/pilot-data";
import { finalizePilotReview, pilotReviewContext } from "@/lib/chats/pilot-review-context";
import { pilotFeedbackInput, type PilotFeedback } from "@/lib/chats/pilot-training";
import { readPilotFeedback, savePilotFeedback } from "@/lib/chats/pilot-training-store";
import { MaasHttpError } from "@/lib/huawei-maas/client";
import { getHuaweiMaasApiKey } from "@/lib/leads/ai/key";
import { getCurrentUser } from "@/lib/supabase/server";

const inputSchema = z.object({ id: z.uuid(), revision: z.string().max(12_000), automatic: z.boolean().optional(), feedback: pilotFeedbackInput.optional() });
const DAY = 24 * 60 * 60 * 1000;
const requests = new Map<string, { at: number; result: Promise<PilotReview> }>();
const attempts = new Map<string, number[]>();

function fail(message: string, status: number) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isChatPilot()) return new Response(null, { status: 404 });
  const host = request.headers.get("host");
  if (!host || !/^(localhost|127\.0\.0\.1):\d+$/.test(host) || request.headers.get("origin") !== `http://${host}`) {
    return fail("Origen inválido.", 403);
  }
  const user = await getCurrentUser();
  if (!user || !isAllowedEmail(user.email)) return fail("Volvé a ingresar al piloto.", 401);
  const parsed = inputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("No se pudo identificar la versión del chat.", 400);
  const isTrial = pilotTrialChatIds().includes(parsed.data.id);
  if (parsed.data.automatic && (!isTrial || parsed.data.feedback || process.env.CHAT_PILOT_HUB_TOKEN)) {
    return fail("Este chat no está habilitado para el análisis automático desde la pestaña.", 403);
  }

  const { db, account } = await getPilotConnection();
  if (!account) return fail("La cuenta de Instagram no está disponible.", 404);
  const { data: chat, error: chatError } = await pilotConversations(db, account.id).eq("id", parsed.data.id).maybeSingle();
  if (chatError || !chat) return fail("No se pudo leer este chat.", 404);
  const revision = pilotRevision(chat);
  if (revision !== parsed.data.revision) return fail("El chat cambió. Actualizá la vista y volvé a analizarlo.", 409);
  const [{ messages, error }, resource] = await Promise.all([
    readPilotMessages(db, chat.id, 24),
    readPilotResource(db, account.id, chat.source_automation_id),
  ]);
  if (error) return fail("No se pudo leer el historial.", 503);
  const latest = messages.at(-1);
  if (parsed.data.automatic && !pilotTrialCanReview(chat, latest, Date.now())) {
    return fail("La prueba está esperando un DM nuevo con la ventana abierta.", 409);
  }
  const contextGap = pilotContextGap(messages, Boolean(resource));
  const signals = chat.tags.slice(0, 20);
  if (parsed.data.feedback) {
    const record: PilotFeedback = {
      ...parsed.data.feedback, chatId: chat.id, revision, savedAt: new Date().toISOString(), contextGap, signals,
    };
    try {
      await savePilotFeedback(account.id, record);
      return Response.json({ feedback: record }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return fail("No se pudo guardar el entrenamiento en este equipo.", 500);
    }
  }

  if (!messages.some((message) => message.direction === "IN")
    || !sameMessageDate(messages.at(-1)?.occurred_at ?? null, chat.last_message_at)) {
    return fail("El historial todavía no está sincronizado. Actualizá la vista antes de analizarlo.", 409);
  }
  const savedFeedback = await readPilotFeedback(account.id).catch(() => null);
  if (!savedFeedback) return fail("No se pudo leer el entrenamiento guardado en este equipo.", 500);
  const context = await pilotReviewContext(db, account.id, user.id, chat, messages, resource, savedFeedback, isTrial);
  const cacheKey = JSON.stringify([user.id, chat.id, revision, context.criteriosValidados, context.estiloHistoricoDelEquipo, context.ejemplosHumanosHistoricos]);
  const now = Date.now();
  for (const [key, entry] of requests) {
    if (entry.at <= now - DAY) requests.delete(key);
  }

  let cached = requests.get(cacheKey);
  if (!cached) {
    const secret = await getHuaweiMaasApiKey();
    if (!secret.ok) return fail("Tu usuario necesita una API key de Huawei Cloud MaaS guardada en el CRM.", 422);
    // La segunda comprobación cubre clics simultáneos durante la lectura.
    cached = requests.get(cacheKey);
    if (!cached) {
      const recent = (attempts.get(account.id) ?? []).filter((at) => at > now - DAY);
      if (recent.length >= 24) return fail("Alcanzaste el límite local de 24 análisis en 24 horas.", 429);
      attempts.set(account.id, [...recent, now]);
      const result = reviewPilotInstagramChat(secret.apiKey, context)
        .then((review) => finalizePilotReview(review, revision, latest, context));
      cached = { at: now, result };
      requests.set(cacheKey, cached);
    }
  }
  try {
    return Response.json({ review: await cached.result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (requests.get(cacheKey) === cached) requests.delete(cacheKey);
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return fail("DeepSeek tardó más de 40 segundos. Podés reintentar o guardar tu evaluación del chat.", 504);
    }
    if (error instanceof MaasHttpError) {
      if (error.status === 401 || error.status === 403) return fail("Huawei rechazó la credencial guardada de tu usuario.", 502);
      if (error.status === 429) return fail("Huawei alcanzó el límite de consultas. Probá más tarde.", 429);
      return fail("Huawei no pudo procesar el análisis en este momento. Podés reintentar.", 502);
    }
    return fail("DeepSeek no entregó un análisis válido. Podés reintentar o guardar tu evaluación del chat.", 502);
  }
}
