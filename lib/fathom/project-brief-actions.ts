"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { missingCrm } from "@/lib/crm/db";
import { getHuaweiMaasApiKey } from "@/lib/leads/ai/key";
import { getTeamDirectory } from "@/lib/leads/team/queries";
import { createClient, requireUser } from "@/lib/supabase/server";
import { confirmedProjectBrief, projectBrief, type ProjectBrief } from "./project-brief";
import { generateProjectBrief } from "./project-brief-ai";
import { asFathomCrm } from "./project-brief-db";

const operation = z.object({
  noteId: z.uuid(), version: z.uuid().nullable(), confirm: z.boolean(), brief: z.unknown(),
});

async function persistBrief(noteId: string, brief: ProjectBrief, version: string | null, confirm: boolean) {
  const db = asFathomCrm(await createClient());
  const { data, error } = await db.rpc("crm_write_fathom_project_brief", {
    p_note_id: noteId, p_brief: brief, p_expected_version: version ?? undefined, p_confirm: confirm,
  });
  if (missingCrm(error)) return { ok: false as const, message: "Falta aplicar la migración de briefs del CRM." };
  if (error?.code === "PT409") {
    return { ok: false as const, stale: true, message: "Alguien guardó otra versión. Volvé a abrir el brief para ver los cambios." };
  }
  if (error?.code === "PT422") {
    return { ok: false as const, message: "Creá la ficha de cliente desde el lead para poder confirmar el proyecto." };
  }
  if (error?.message === "Responsable fuera del equipo") {
    return { ok: false as const, message: "Elegí responsables que pertenezcan al equipo del cliente." };
  }
  const saved = projectBrief.safeParse(data?.brief);
  if (error || !data || !saved.success) return { ok: false as const, message: "No se pudo guardar el brief de esta minuta." };
  revalidatePath("/leads", "layout");
  return { ok: true as const, brief: saved.data, version: data.edit_version, projectId: data.project_id };
}

export async function saveFathomProjectBrief(input: unknown) {
  await requireUser();
  const fields = operation.safeParse(input);
  if (!fields.success) return { ok: false as const, message: "Revisá los datos del brief." };
  const { confirm, noteId, brief, version } = fields.data;
  const parsed = (confirm ? confirmedProjectBrief : projectBrief).safeParse(brief);
  if (!parsed.success) return { ok: false as const, message: parsed.error.issues[0]?.message ?? "Revisá los datos del brief." };
  return persistBrief(noteId, parsed.data, version, confirm);
}

export async function draftFathomProjectBrief(noteId: unknown) {
  await requireUser();
  const id = z.uuid().safeParse(noteId);
  if (!id.success) return { ok: false as const, message: "No se encontró la minuta de diagnóstico." };

  try {
    const db = asFathomCrm(await createClient());
    const { data: note, error } = await db.from("crm_meeting_notes")
      .select("title,meeting_at,summary,action_items").eq("id", id.data).eq("stage", "diagnosis").maybeSingle();
    if (error || !note) return { ok: false as const, message: "No se encontró la minuta de diagnóstico en esta ficha." };
    const existing = await db.from("crm_fathom_project_briefs").select("brief,edit_version,project_id").eq("note_id", id.data).maybeSingle();
    if (existing.error) return { ok: false as const, message: "No se pudo consultar el brief de la minuta." };
    if (existing.data) {
      const saved = projectBrief.safeParse(existing.data.brief);
      if (!saved.success) return { ok: false as const, message: "No se pudo leer el brief guardado." };
      return { ok: true as const, brief: saved.data, version: existing.data.edit_version, projectId: existing.data.project_id };
    }

    const key = await getHuaweiMaasApiKey();
    if (!key.ok) return { ok: false as const, message: key.message };
    const people = await getTeamDirectory();
    const brief = await generateProjectBrief(key.apiKey, note, people.map(({ ownerId, name }) => ({ id: ownerId, label: name })));
    return persistBrief(id.data, brief, null, false);
  } catch {
    return { ok: false as const, message: "No se pudo generar el brief con Huawei Cloud MaaS. Podés reintentar o completarlo manualmente." };
  }
}
