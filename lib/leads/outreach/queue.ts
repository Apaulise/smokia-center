import type { GeneratedOpening } from "@/lib/leads/ai/opening";
import type { LeadsClient } from "@/lib/leads/contact";
import { missingCrm } from "@/lib/crm/db";
import { asOutreach, type OutreachDraft } from "./db";

type GenerationResult = { ok: true; opening: GeneratedOpening } | { ok: false; message: string; status?: number };

export const outreachPageSize = 20;

export async function listOutreach(db: LeadsClient, listId: string, name: string, state: string, page: number) {
  const from = (page - 1) * outreachPageSize;
  const { data, error } = await asOutreach(db).rpc("crm_list_cold_outreach", {
    p_list: listId, p_name: name, p_state: state,
  }).range(from, from + outreachPageSize);
  if (error && !missingCrm(error)) throw new Error("No se pudo cargar la cola de prospección.");
  const rows = data ?? [];
  return { ready: !error, hasNext: rows.length > outreachPageSize, rows: rows.slice(0, outreachPageSize) };
}

export async function queueColdOpening(
  db: LeadsClient, ownerId: string, leadId: string, agent: string | null,
  generate: () => Promise<GenerationResult>,
): Promise<{ ok: true; draft: OutreachDraft } | { ok: false; status: number; message: string }> {
  const outreach = asOutreach(db);
  const { data: current, error: readError } = await outreach.from("crm_outreach_drafts").select("*")
    .eq("owner_id", ownerId).eq("lead_id", leadId).maybeSingle();
  if (readError) return outreachError(readError);
  if (current) return { ok: true, draft: current };

  const { data: eligible, error: eligibilityError } = await outreach.rpc("crm_cold_outreach_eligible", {
    p_owner: ownerId, p_lead: leadId,
  });
  if (eligibilityError) return outreachError(eligibilityError);
  if (!eligible) return { ok: false, status: 409, message: "El lead no está disponible para una primera apertura en Listas." };

  const result = await generate();
  if (!result.ok) return { ok: false, status: result.status ?? 502, message: result.message };
  const { opening } = result;
  const { data: draft, error } = await outreach.rpc("crm_queue_cold_outreach", {
    p_owner: ownerId, p_lead: leadId, p_body: opening.message, p_angle: opening.angle,
    p_variant: opening.variant, p_agent: agent,
  });
  if (error) return outreachError(error);
  if (!draft?.id) return { ok: false, status: 409, message: "El lead cambió mientras se generaba el borrador." };
  return { ok: true, draft };
}

function outreachError(error: { code: string }) {
  if (missingCrm(error)) return { ok: false, status: 503, message: "La cola requiere la migración de Prospección." } as const;
  console.error("queueColdOpening", error.code);
  return { ok: false, status: 500, message: "No se pudo guardar el borrador." } as const;
}
