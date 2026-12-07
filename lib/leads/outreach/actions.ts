"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { generateLeadOpening } from "@/lib/leads/ai/actions";
import { editDistance } from "@/lib/leads/ai/style/diff";
import { SHORT_MESSAGE_MAX_LENGTH } from "@/lib/leads/message-limits";
import { createClient, requireUser } from "@/lib/supabase/server";
import { asOutreach } from "./db";
import { queueColdOpening } from "./queue";

type Result = { ok: boolean; message: string };

const ids = z.object({ leadId: z.uuid(), listId: z.uuid() });
const decisionSchema = ids.extend({
  draftId: z.uuid(),
  revision: z.number().int().positive(),
  action: z.enum(["save", "approve", "reopen", "sent"]),
  body: z.string().trim().min(1).max(SHORT_MESSAGE_MAX_LENGTH).optional(),
});

function refreshOutreach(listId: string, leadId: string) {
  revalidatePath(`/leads/lista/${listId}/prospeccion`);
  revalidatePath(`/leads/lista/${listId}`);
  revalidatePath(`/leads/${leadId}`);
}

export async function queueLeadOpening(input: z.input<typeof ids>): Promise<Result> {
  const user = await requireUser();
  const parsed = ids.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Lead o lista inválidos." };

  const { leadId, listId } = parsed.data;
  const db = await createClient();
  const { data: lead } = await db.from("leads").select("id, phone").eq("id", leadId).eq("lead_list_id", listId)
    .eq("owner_id", user.id).maybeSingle();
  if (!lead?.phone?.trim()) return { ok: false, message: "El lead no está disponible en esta lista o no tiene teléfono." };

  const result = await queueColdOpening(db, user.id, leadId, null, () => generateLeadOpening(leadId));
  if (!result.ok) return { ok: false, message: result.message };
  refreshOutreach(listId, leadId);
  return { ok: true, message: "Borrador generado." };
}

export async function decideLeadOpening(input: z.input<typeof decisionSchema>): Promise<Result> {
  const user = await requireUser();
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Revisá el texto y el estado del borrador." };

  const { action, body, draftId, leadId, listId, revision } = parsed.data;
  const db = await createClient();
  const { data: lead } = await db.from("leads").select("id").eq("id", leadId)
    .eq("lead_list_id", listId).eq("owner_id", user.id).maybeSingle();
  if (!lead) return { ok: false, message: "El lead ya no está en esta lista." };

  const outreach = asOutreach(db);
  let distance: number | null = null;
  if (action === "sent") {
    const { data: draft, error } = await outreach.from("crm_outreach_drafts").select("body,generated_body")
      .eq("id", draftId).eq("lead_id", leadId).eq("owner_id", user.id).maybeSingle();
    if (error || !draft) return { ok: false, message: "No se pudo leer el borrador aprobado." };
    distance = editDistance(draft.generated_body, draft.body);
  } else {
    const { data: draft } = await outreach.from("crm_outreach_drafts").select("id")
      .eq("id", draftId).eq("lead_id", leadId).eq("owner_id", user.id).maybeSingle();
    if (!draft) return { ok: false, message: "El borrador ya no está disponible." };
  }

  const { data, error } = await outreach.rpc("crm_decide_cold_outreach", {
    p_id: draftId, p_revision: revision, p_action: action, p_body: body ?? null, p_edit_distance: distance,
  });
  if (error) {
    console.error("crm_decide_cold_outreach", error.code);
    return { ok: false, message: "No se pudo actualizar el borrador." };
  }
  if (!data) return { ok: false, message: "El borrador o el lead cambió. Actualizá la página y revisá su estado." };
  refreshOutreach(listId, leadId);
  if (action === "sent") {
    revalidatePath("/leads");
    revalidatePath("/leads/objetivo");
  }
  const messages = { save: "Cambios guardados.", approve: "Borrador aprobado.", reopen: "Borrador vuelto a revisión.", sent: "Envío manual registrado." };
  return { ok: true, message: messages[action] };
}
