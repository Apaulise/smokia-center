"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createPlannerItem } from "@/lib/brand/planner/actions";
import { CONTENT_KINDS, CONTENT_OBJECTIVES, EDITABLE_STATUSES } from "@/lib/brand/planner/schema";
import { createClient, requireUser } from "@/lib/supabase/server";

type Result = { ok: true; message: string } | { ok: false; message: string } | null;
const PATH = "/leads/agencia/contenido";

const idea = z.object({
  title: z.string().trim().min(1, "Escribí un título.").max(200, "El título es demasiado largo."),
  kind: z.enum(CONTENT_KINDS),
  objective: z.enum(CONTENT_OBJECTIVES).nullable(),
});

export async function addEditorialIdea(_: Result, formData: FormData): Promise<Result> {
  const parsed = idea.safeParse({
    title: formData.get("title"),
    kind: formData.get("kind"),
    objective: formData.get("objective") || null,
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const result = await createPlannerItem("INSTAGRAM", { ...parsed.data, status: "IDEA" });
  if (!result.ok) return result;
  revalidatePath(PATH);
  return { ok: true, message: "Idea guardada." };
}

const transition = z.object({ id: z.string().uuid(), from: z.enum(EDITABLE_STATUSES), to: z.enum(EDITABLE_STATUSES) });

export async function moveEditorialItem(_: Result, formData: FormData): Promise<Result> {
  const input = transition.safeParse({ id: formData.get("id"), from: formData.get("from"), to: formData.get("to") });
  if (!input.success) return { ok: false, message: "La etapa elegida no es válida." };
  const user = await requireUser();
  const db = await createClient();
  const { id, from, to } = input.data;
  const { data, error } = await db.from("brand_content_items").update({ status: to })
    .eq("id", id).eq("owner_id", user.id).eq("platform", "INSTAGRAM").eq("status", from)
    .is("scheduled_for", null).is("published_at", null).select("id").maybeSingle();
  if (error) return { ok: false, message: "No se pudo mover la pieza." };
  revalidatePath(PATH);
  if (!data) return { ok: false, message: "La pieza cambió. Revisá su etapa antes de volver a moverla." };
  revalidatePath("/marca/planificador");
  return { ok: true, message: "Etapa actualizada." };
}
