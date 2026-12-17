import { sameMessageDate, suggestedFollowUpAt } from "@/lib/chats/attention";
import { replyWindow } from "@/lib/chats/window";

export const CHAT_PILOT_PATH = "/leads/chats";
export const CHAT_PILOT_REVIEW_PATH = "/api/chats/pilot/review";
export const CHAT_PILOT_HUB_PATH = "/api/chats/pilot/hub";

export function isChatPilot() {
  return process.env.NODE_ENV === "development" && process.env.CHAT_PILOT_LOCAL === "1";
}

export function pilotTrialChatIds() {
  return [...new Set([process.env.CHAT_PILOT_TRIAL_CHAT_ID, ...(process.env.CHAT_PILOT_TRIAL_CHAT_IDS ?? "").split(",")]
    .map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];
}

export function chatPilotAccess(path: string, method: string) {
  if (path === CHAT_PILOT_REVIEW_PATH) return method === "POST";
  if (path === CHAT_PILOT_HUB_PATH) return method === "GET" || method === "POST";
  return (method === "GET" || method === "HEAD")
    && ["/", "/login", "/auth/callback", CHAT_PILOT_PATH].includes(path);
}

export type PilotSignals = {
  tags: string[];
  last_message_at: string | null;
  last_inbound_at: string | null;
  follow_up_at: string | null;
  source_automation_id?: string | null;
};

export type PilotIntent = "negocio" | "curioso" | null;
export type PilotAction = "handoff" | "reply" | "review" | "follow_up" | "scheduled" | "wait" | "close";
export const PILOT_DECISIONS = ["reply", "review", "follow_up", "wait", "close"] as const;
export const PILOT_CONTEXT_QUESTION = "¡Dale! ¿Me recordás qué recurso querías que te pase?";
export type PilotDecision = typeof PILOT_DECISIONS[number];
export type PilotReview = {
  revision: string;
  decision: PilotDecision;
  tags: string[];
  reason: string;
  draft: string;
  criteriaUsed?: number;
  historyExamplesUsed?: number;
  historyStyleSampleSize?: number;
  meetingEvidence?: string | null;
  delivery?: PilotDelivery;
};

export const PILOT_DELIVERIES = ["sent", "handoff", "waiting_for_team", "skipped", "delivery_unconfirmed"] as const;
export type PilotDelivery = typeof PILOT_DELIVERIES[number];

export function pilotAutoReplyEnabled(chatId: string, inboundAt: string) {
  const started = Date.parse(process.env.CHAT_PILOT_AUTO_REPLY_FROM ?? "");
  return isChatPilot() && chatId === process.env.CHAT_PILOT_AUTO_REPLY_CHAT_ID && Date.parse(inboundAt) >= started;
}

export function pilotAutoReplyDecision(
  review: Pick<PilotReview, "decision" | "tags" | "draft" | "meetingEvidence">,
  turn: { alreadyAnswered: boolean; inbound: { direction: string; body: string | null; occurred_at: string; attachmentTypes: readonly string[] } },
  now: number,
): "send" | "handoff" | "skipped" {
  if (review.decision === "close") return "skipped";
  if (review.tags.includes("intervenir")) return "handoff";
  if (review.tags.includes("no_agenda") && !review.meetingEvidence && proposesMeeting(review.draft)) return "skipped";
  if (review.decision === "wait" && !review.meetingEvidence) return "skipped";
  if (review.tags.includes("agenda")) return "handoff";
  const { inbound } = turn;
  if (turn.alreadyAnswered || inbound.direction !== "IN" || replyWindow(inbound.occurred_at, now).state !== "open") return "skipped";
  if (/\b(?:no me (?:escribas|escriban|contactes|contacten)|darme de baja|stop)\b/iu.test(inbound.body ?? "")) return "skipped";
  if (review.decision === "wait") return "skipped";
  if (review.decision !== "reply" || !inbound.body?.trim() || inbound.attachmentTypes.length || !review.draft.trim()
    || /(?:https?:\/\/|www\.|\b\S+@\S+\.\S+|\b(?:agend[eé]|reserv[eé]|program[eé]|confirm[eé]|agendado|reservado|confirmado)(?![\p{L}\p{N}]))/iu.test(review.draft)) {
    return "handoff";
  }
  return "send";
}

export function pilotInvitationAcknowledged(incoming: string | null | undefined, previousOutbound: string | null | undefined) {
  if (!incoming || !previousOutbound) return false;
  const normalize = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  const invitation = /(?:\b(?:mande|mandamos|envie|enviamos|paso|comparti|compartimos)\b.{0,45}\b(?:invitacion|evento)\b|\b(?:invitacion|evento)\b.{0,20}\b(?:enviad[oa]|mandad[oa])\b)/u;
  const acknowledgment = /^(?:(?:perfecto|dale|genial|listo|buenisimo|excelente|ok) )?(?:me llego|me acaba de llegar|la recibi|lo recibi|confirmo recepcion)(?: gracias| muchas gracias)?$/u;
  return !/[?¿]/u.test(incoming) && invitation.test(normalize(previousOutbound)) && acknowledgment.test(normalize(incoming));
}

export function pilotTrialCanReview(chat: PilotSignals, latest: { direction: string; occurred_at: string } | undefined, now: number) {
  return latest?.direction === "IN"
    && sameMessageDate(latest.occurred_at, chat.last_message_at)
    && sameMessageDate(latest.occurred_at, chat.last_inbound_at)
    && replyWindow(chat.last_inbound_at, now).state === "open";
}

export function pilotUnattendedInbound<T extends { direction: string; origin: string; body: string | null; occurred_at: string }>(
  chat: PilotSignals, messages: readonly T[], now: number,
) {
  const head = messages.at(-1);
  const index = messages.findLastIndex((message) => message.direction === "IN");
  if (!head || index < 0 || !sameMessageDate(head.occurred_at, chat.last_message_at)
    || replyWindow(chat.last_inbound_at, now).state !== "open") return null;
  const inbound = messages[index];
  const after = messages.slice(index + 1);
  if (!sameMessageDate(inbound.occurred_at, chat.last_inbound_at)
    || after.some((message) => message.direction !== "OUT" || message.origin !== "AUTOMATIZACION")) return null;
  return {
    inbound, alreadyAnswered: after.length > 0,
    previousOutbound: messages.slice(0, index).findLast((message) => message.direction === "OUT")?.body ?? null,
  };
}

export function pilotMeetingOpportunity(
  review: Pick<PilotReview, "decision" | "tags" | "meetingEvidence">,
  latest: { direction: string; body: string | null } | undefined,
  turn?: { alreadyAnswered: boolean; previousOutbound: string | null },
) {
  if (review.decision === "close" || review.decision === "follow_up" || !review.tags.includes("agenda")) return null;
  if (latest?.direction !== "IN" || !latest.body?.trim()) return null;
  const evidence = review.meetingEvidence?.trim().replace(/^["'“‘«]+|["'”’»]+$/g, "");
  const normalized = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
  const invitation = /\b(?:te va|te sirve|te parece|coordinamos|agendamos|podemos hacer)\b[^.!?]{0,48}\b(?:llamada|reuni[oó]n|videollamada)\b/iu;
  const scheduling = /\b(?:agend\S*|coordin\S*|reuni[oó]n|llamada|videollamada|horarios?|disponibilidad|qu[eé] d[ií]a)\b/iu;
  const negative = /\b(?:no (?:quiero|me interesa|podemos|puedo|gracias|me sirve|me va|agend\w*)|prefiero (?:que no|por (?:ac[aá]|chat|texto)|seguir por)|sin (?:llamada|reuni[oó]n)|por ahora no)\b/iu;
  const inSchedulingContext = scheduling.test(latest.body) || Boolean(turn?.previousOutbound && invitation.test(turn.previousOutbound));
  if (inSchedulingContext && !negative.test(latest.body) && evidence && evidence.length >= 8
    && normalized(latest.body).includes(normalized(evidence))) return evidence;
  const agreement = /^(?:s[ií](?:,?\s+dale)?|dale|de una|me sirve|perfecto)[.!¡ ]*$/iu;
  if (turn?.previousOutbound && invitation.test(turn.previousOutbound) && agreement.test(latest.body.trim())) {
    return latest.body.trim();
  }
  const explicitRequest = /(?:^|[.!?¿\n]\s*)((?:podemos|podr[ií]amos|quiero|me gustar[ií]a)\s+(?:coordinar|agendar|programar|tener|hacer)\s+(?:(?:un|una)\s+)?(?:llamada|videollamada|reuni[oó]n)\b)/iu;
  return latest.body.match(explicitRequest)?.[1] ?? null;
}

export function pilotContextGap(
  messages: readonly { direction: string; body: string | null; attachmentTypes: string[] }[],
  hasKnownResource: boolean,
) {
  const latest = messages.at(-1);
  const previous = messages.findLast((message) => message.direction === "OUT");
  if (hasKnownResource || latest?.direction !== "IN" || !previous || previous.body?.trim()) return false;
  const text = latest.body?.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^\p{L}\p{N} ]/gu, " ").trim().replace(/\s+/g, " ");
  return !text || /^(?:(?:dale|si|de una|ok|bueno|genial)(?: (?:pasalo|mandalo|pasamelo|mandamelo|por favor|gracias))?|pasalo|mandalo|pasamelo|mandamelo)$/.test(text);
}

export function resolvePilotContext(review: Pick<PilotReview, "decision" | "reason" | "draft" | "tags" | "meetingEvidence">, hasGap: boolean, attachmentOnly = false) {
  if (attachmentOnly) {
    return {
      ...review, decision: "review" as const, tags: [], draft: "", meetingEvidence: null,
      reason: "El último mensaje es un adjunto sin texto del contacto. Falta contexto para calificarlo o proponer una respuesta.",
    };
  }
  if (!hasGap || review.tags.length > 0 || (review.decision !== "wait" && review.decision !== "review")) return review;
  return { ...review, decision: "review" as const, draft: review.draft || PILOT_CONTEXT_QUESTION };
}

export function prioritizedSignals(tags: string[]) {
  const rank = (tag: string) => Number(/^(intervenir|no_agenda)$/i.test(tag.trim()));
  return tags.slice().sort((a, b) => rank(b) - rank(a)).slice(0, 20);
}

function commercialTags(tags: string[]) {
  return tags.map((tag) => tag.trim().toLowerCase()).map((tag) => tag === "curiosos" ? "curioso" : tag);
}

export function proposesMeeting(text: string) {
  return /\b(?:agend\w*|llamada|videollamada|reuni[oó]n|meet|zoom|calendly|reservar un turno|coordinamos|disponibilidad|qu[eé] (?:d[ií]a|horario)|te (?:va|sirve) (?:hoy|ma[nñ]ana|el \w+|a las))\b/iu.test(text);
}

/** Las señales operativas vienen del CRM, nunca se confían a la salida del modelo.
 * Una nueva aceptación verificable puede reabrir la agenda. */
export function applyRoutingSignals(
  review: Pick<PilotReview, "tags" | "decision" | "meetingEvidence" | "draft" | "reason">, signals: string[],
) {
  const flags = commercialTags(signals);
  const tags = new Set(review.tags);
  const declined = flags.includes("no_agenda") && !review.meetingEvidence;
  if (declined) {
    tags.delete("agenda");
    tags.add("no_agenda");
  }
  if (flags.includes("intervenir")) tags.add("intervenir");
  const result = { ...review, tags: [...tags] };
  if (review.decision === "close") return { ...result, draft: "", meetingEvidence: null };
  if (declined && proposesMeeting(review.draft)) {
    result.draft = "";
    result.decision = "wait";
    result.reason = "Continuar por texto sin volver a proponer una reunión.";
  }
  if (tags.has("intervenir") && !review.meetingEvidence) {
    return { ...result, decision: "review" as const, reason: "Zernio pidió intervención humana. Revisá el hilo antes de responder." };
  }
  return result;
}

export function pilotRevision(chat: PilotSignals) {
  return JSON.stringify([chat.last_message_at, chat.last_inbound_at, chat.follow_up_at, chat.source_automation_id ?? null, [...chat.tags].sort()]);
}

export function evaluatePilotChat(chat: PilotSignals, review: PilotReview | null, override: PilotIntent | undefined, now: number) {
  const signals = commercialTags(chat.tags);
  const current = review?.revision === pilotRevision(chat) ? review : null;
  const classified = current ? commercialTags(current.tags) : signals;
  const business = classified.includes("negocio");
  const curious = classified.includes("curioso");
  const intent = override !== undefined ? override : business === curious ? null : business ? "negocio" : "curioso";
  const declined = signals.includes("no_agenda") && !current?.meetingEvidence;
  const manual = signals.includes("intervenir");
  const agenda = classified.includes("agenda") && !declined && current?.decision !== "close";
  const incoming = sameMessageDate(chat.last_message_at, chat.last_inbound_at);
  const open = replyWindow(chat.last_inbound_at, now).state === "open";
  const relevant = intent === "negocio" || agenda;
  const storedFollowUp = Number.isFinite(Date.parse(chat.follow_up_at ?? "")) ? chat.follow_up_at : null;
  const shouldFollowUp = current ? current.decision === "follow_up" : relevant && signals.includes("seguimiento");
  const followUpAt = !incoming && chat.last_message_at && chat.last_inbound_at && (!current || shouldFollowUp)
    ? storedFollowUp ?? (open && shouldFollowUp
      ? suggestedFollowUpAt(chat.last_message_at, chat.last_inbound_at) : null)
    : null;
  const tags = [intent, agenda ? "agenda" : null, followUpAt ? "seguimiento" : null,
    manual ? "intervenir" : null, declined ? "no_agenda" : null].filter((tag): tag is string => tag !== null);

  let action: PilotAction = "wait";
  if (current?.decision === "close") action = "close";
  else if (manual) action = "handoff";
  else if (current?.decision === "review") action = "review";
  else if (incoming && relevant && current?.decision !== "wait") action = "handoff";
  else if (incoming && current?.decision === "reply") action = "reply";
  else if (followUpAt) action = Date.parse(followUpAt) <= now ? "follow_up" : "scheduled";
  else if (!current && (business && curious || (incoming && !intent && !agenda))) action = "review";
  return { tags, intent, agenda, followUpAt, action, source: override !== undefined ? "manual" : current ? "agent" : "rules", review: current };
}
