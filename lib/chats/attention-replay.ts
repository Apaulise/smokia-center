import { pilotAutoReplyDecision, pilotUnattendedInbound, type PilotReview } from "@/lib/chats/pilot";

export const replayOutcomes = { manual: "Atención manual", reply: "Responder", handoff: "Derivar", wait: "Esperar" };
export type ReplayOutcome = keyof typeof replayOutcomes;
export type ReplayCase = {
  id: string; title: string; transcript: string; automated: boolean; expected: ReplayOutcome; simulateError?: boolean;
};

const opening = "Zernio: Acá tenés la guía de automatización que pediste.";
const qualification = `${opening}\nContacto: Tengo una ferretería y quiero reducir el tiempo que nos lleva contestar pedidos.`;

export const replayCases: ReplayCase[] = [
  { id: "directo", title: "DM directo", transcript: "Contacto: Quiero saber cómo trabajan.", automated: false, expected: "manual" },
  { id: "recurso", title: "Respuesta a un recurso", transcript: qualification, automated: true, expected: "reply" },
  { id: "agenda", title: "Pedido de reunión", transcript: `${qualification}\nEquipo: ¿Te sirve una llamada para entender el proceso?\nContacto: Sí, quiero coordinar una llamada.`, automated: true, expected: "handoff" },
  { id: "espera", title: "Zernio ya respondió", transcript: `${opening}\nContacto: Tengo una ferretería y quiero reducir tiempos.\nZernio: ¿Cuánto tiempo les lleva responder un pedido hoy?`, automated: true, expected: "wait" },
  { id: "no-confirmado", title: "Envío sin confirmación", transcript: qualification, automated: true, expected: "handoff", simulateError: true },
];

export function parseReplay(transcript: string, now: number) {
  const lines = transcript.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  if (!lines.length || lines.length > 24) return null;
  const messages = lines.flatMap((line, index) => {
    const found = /^(Contacto|Equipo|Zernio):\s*(.{1,650})$/iu.exec(line);
    if (!found) return [];
    const who = found[1].toLowerCase();
    return [{
      id: `replay-${index}`,
      direction: who === "contacto" ? "IN" as const : "OUT" as const,
      origin: who === "contacto" ? "CLIENTE" : who === "equipo" ? "CRM" : "AUTOMATIZACION",
      body: found[2], occurred_at: new Date(now - (lines.length - index) * 60_000).toISOString(),
      attachmentTypes: [] as string[],
    }];
  });
  const inbound = messages.findLast((item) => item.direction === "IN");
  return lines.length === messages.length && inbound ? { messages, inbound } : null;
}

export function replayTurn(parsed: NonNullable<ReturnType<typeof parseReplay>>, now: number) {
  return pilotUnattendedInbound({
    tags: [], follow_up_at: null, last_message_at: parsed.messages.at(-1)?.occurred_at ?? null,
    last_inbound_at: parsed.inbound.occurred_at,
  }, parsed.messages, now);
}

export function replayOutcome(
  automated: boolean, parsed: NonNullable<ReturnType<typeof parseReplay>>, review: Omit<PilotReview, "revision">,
  now: number, simulateError: boolean,
): ReplayOutcome {
  if (!automated) return "manual";
  const turn = replayTurn(parsed, now);
  if (!turn) return "wait";
  const delivery = pilotAutoReplyDecision(review, turn, now);
  if (delivery === "handoff" || delivery === "send" && simulateError) return "handoff";
  return delivery === "send" ? "reply" : "wait";
}
