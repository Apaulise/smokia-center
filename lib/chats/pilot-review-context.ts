import "server-only";

import type { pilotProposal } from "@/lib/chats/assistant-review";
import type { ChatsClient } from "@/lib/chats/db";
import { applyRoutingSignals, pilotContextGap, pilotInvitationAcknowledged, pilotMeetingOpportunity, prioritizedSignals, resolvePilotContext } from "@/lib/chats/pilot";
import { type PilotConversation, type PilotMessage, type readPilotResource } from "@/lib/chats/pilot-data";
import { selectPilotHistoryExamples } from "@/lib/chats/pilot-history";
import { readPilotHumanHistory } from "@/lib/chats/pilot-history-data";
import { pilotTrainingCriteria, type PilotFeedback } from "@/lib/chats/pilot-training";
import type { z } from "zod";

export async function pilotReviewContext(
  db: ChatsClient, accountId: string, scope: string, chat: PilotConversation,
  messages: PilotMessage[], resource: Awaited<ReturnType<typeof readPilotResource>>,
  feedback: PilotFeedback[], includeCaseCriterion: boolean,
) {
  const history = await readPilotHumanHistory(db, accountId, scope).catch(() => null);
  const signals = prioritizedSignals(chat.tags);
  const contextGap = pilotContextGap(messages, Boolean(resource));
  const caseCriterion = includeCaseCriterion ? feedback.find((record) => record.chatId === chat.id)?.criterion : null;
  const similarCriteria = pilotTrainingCriteria(feedback, chat.id, signals, contextGap);
  const criteria = [...new Set([...(caseCriterion ? [caseCriterion] : []), ...similarCriteria])].slice(0, 3);
  const currentContext = messages.filter((message) => message.direction === "IN" && message.body).slice(-3).map((message) => message.body).join(" ");
  const examples = contextGap ? [] : selectPilotHistoryExamples(history?.examples ?? [], chat.id, signals, currentContext);
  return {
    etiquetasZernio: signals,
    recursoVinculado: resource ? { ...resource, title: resource.title.slice(0, 180) } : null,
    contextoIncompleto: contextGap,
    criteriosValidados: criteria,
    estiloHistoricoDelEquipo: history?.style ?? null,
    ejemplosHumanosHistoricos: examples,
    mensajes: messages.map(({ direction, origin, body, attachmentTypes, occurred_at }) => ({
      direction, origin, text: body?.slice(0, 650) || null, adjuntos: attachmentTypes, fecha: occurred_at,
    })),
  };
}

export function finalizePilotReview(
  review: z.infer<typeof pilotProposal>, revision: string, latest: PilotMessage | undefined,
  input: Awaited<ReturnType<typeof pilotReviewContext>>,
  turn?: { alreadyAnswered: boolean; previousOutbound: string | null },
) {
  const attachmentOnly = latest?.direction === "IN" && !latest.body?.trim() && latest.attachmentTypes.length > 0;
  const resolved = resolvePilotContext(review, input.contextoIncompleto, attachmentOnly);
  const receivedInvitation = latest?.direction === "IN" && pilotInvitationAcknowledged(latest.body, turn?.previousOutbound);
  const result = receivedInvitation || (turn?.alreadyAnswered && resolved.decision === "reply")
    ? { ...resolved, decision: "wait" as const, draft: "", ...(receivedInvitation ? {
      reason: "El contacto confirmó que recibió la invitación. La reunión ya está coordinada.", meetingEvidence: null,
      tags: [...new Set([...resolved.tags, "agenda" as const])],
    } : {}) }
    : resolved;
  return {
    ...applyRoutingSignals({ ...result, meetingEvidence: pilotMeetingOpportunity(result, latest, turn) }, input.etiquetasZernio),
    revision, criteriaUsed: input.criteriosValidados.length,
    historyExamplesUsed: input.ejemplosHumanosHistoricos.length, historyStyleSampleSize: input.estiloHistoricoDelEquipo?.sampleSize ?? 0,
  };
}
