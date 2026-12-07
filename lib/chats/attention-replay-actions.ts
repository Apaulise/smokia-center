"use server";

import { z } from "zod";
import { reviewPilotInstagramChat } from "@/lib/chats/assistant-review";
import { parseReplay, replayCases, replayOutcome, replayTurn, type ReplayOutcome } from "@/lib/chats/attention-replay";
import { pilotContextGap } from "@/lib/chats/pilot";
import { finalizePilotReview } from "@/lib/chats/pilot-review-context";
import { getHuaweiMaasApiKey } from "@/lib/leads/ai/key";
import { getCurrentUser } from "@/lib/supabase/server";

type ReplayResult = { expected?: ReplayOutcome; actual?: ReplayOutcome; reason?: string; draft?: string; error?: string };
const custom = z.object({ transcript: z.string().min(1).max(9_000), expected: z.enum(["manual", "reply", "handoff", "wait"]) });

export async function runAttentionReplay(_previous: ReplayResult, form: FormData): Promise<ReplayResult> {
  if (!await getCurrentUser()) return { error: "Volvé a ingresar para ejecutar la prueba." };
  const selected = replayCases.find((value) => value.id === form.get("case"));
  const input = selected ?? custom.safeParse({ transcript: form.get("transcript"), expected: form.get("expected") }).data;
  if (!input) return { error: "Seleccioná un caso o ingresá una conversación válida." };
  const automated = selected?.automated ?? form.get("automated") === "yes";
  const now = Date.now();
  const parsed = parseReplay(input.transcript, now);
  if (!parsed) return { error: "Usá una línea por mensaje, con el prefijo Contacto:, Equipo: o Zernio:." };
  if (!automated) return { expected: input.expected, actual: "manual", reason: "El chat no tiene una automatización de Zernio confirmada." };
  const turn = replayTurn(parsed, now);
  if (!turn) return { expected: input.expected, actual: "wait", reason: "El equipo ya respondió el último mensaje." };
  const key = await getHuaweiMaasApiKey();
  if (!key.ok) return { error: key.message };
  const context = {
    etiquetasZernio: [] as string[], recursoVinculado: null, contextoIncompleto: pilotContextGap(parsed.messages, false),
    criteriosValidados: [] as string[], estiloHistoricoDelEquipo: null, ejemplosHumanosHistoricos: [],
    mensajes: parsed.messages.map((item) => ({ direction: item.direction, origin: item.origin, text: item.body, adjuntos: [], fecha: item.occurred_at })),
    zernioRespondioAlUltimoDM: turn.alreadyAnswered,
  };
  try {
    const proposal = await reviewPilotInstagramChat(key.apiKey, context);
    const review = finalizePilotReview(proposal, "replay", parsed.inbound, context, turn);
    const actual = replayOutcome(true, parsed, review, now, selected?.simulateError ?? false);
    return { expected: input.expected, actual, reason: review.reason, draft: review.draft };
  } catch {
    return { error: "DeepSeek no completó la prueba. Revisá la conexión o volvé a intentar." };
  }
}
