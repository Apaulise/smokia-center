import { z } from "zod";

import { PILOT_DECISIONS } from "@/lib/chats/pilot";

export const pilotFeedbackInput = z.object({
  verdict: z.enum(["approved", "corrected"]),
  intent: z.enum(["negocio", "curioso"]).nullable(),
  agenda: z.boolean(),
  decision: z.enum(PILOT_DECISIONS),
  draft: z.string().trim().max(520),
  note: z.string().trim().max(400),
  criterion: z.string().trim().max(260),
});

export const pilotFeedbackRecord = pilotFeedbackInput.extend({
  chatId: z.uuid(),
  revision: z.string(),
  savedAt: z.string(),
  contextGap: z.boolean(),
  signals: z.array(z.string()),
});

export type PilotFeedbackInput = z.infer<typeof pilotFeedbackInput>;
export type PilotFeedback = z.infer<typeof pilotFeedbackRecord>;

// Ejemplos anonimizados para las instrucciones del piloto. Los textos son ficticios.
export const PILOT_PLAYBOOK = [
  "Invitación ya enviada y recibida: si el último mensaje confirma recepción y no pregunta nada, conservá negocio y agenda si están confirmados. Devolvé wait, sin borrador ni aviso. Una reunión ya acordada no es una nueva oportunidad.",
  "Consulta comercial con llamada rechazada: respondé el punto pendiente por el mismo canal. Mantené negocio y reservá agenda para cuando el contacto reabra la posibilidad de reunirse.",
  "Acepta una reunión o pide día y horario: marcá agenda con las palabras del contacto y derivá al equipo. Proponé un borrador que no invente disponibilidad, fechas ni una invitación enviada.",
  "Pide solo un recurso para uso personal: tratá la consulta como curioso. Si Zernio ya respondió, esperá. Un adjunto sin contexto requiere revisión y un pedido de baja cierra el contacto.",
] as const;

export function pilotTrainingCriteria(
  records: Array<Pick<PilotFeedback, "chatId" | "savedAt" | "criterion" | "contextGap" | "signals">>,
  chatId: string,
  signals: string[],
  contextGap: boolean,
) {
  const relevant = records
    .filter((record) => record.chatId !== chatId && record.criterion.trim() && record.contextGap === contextGap)
    .sort((a, b) => {
      const matches = (record: typeof a) => record.signals.filter((tag) => signals.includes(tag)).length;
      return matches(b) - matches(a) || b.savedAt.localeCompare(a.savedAt);
    });
  return [...new Set(relevant.map((record) => record.criterion))].slice(0, 3);
}
