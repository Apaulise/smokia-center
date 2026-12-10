"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { editorialStages, videoKinds } from "@/lib/brand/content-analytics";
import { asContentAnalytics } from "@/lib/brand/content-analytics-db";
import { createClient, requireUser } from "@/lib/supabase/server";

type Result = { ok: boolean; message: string } | null;

const classification = z.object({
  id: z.uuid(),
  stage: z.enum(editorialStages).or(z.literal("")),
  face: z.enum(["yes", "no", ""]).nullable(),
});

export async function savePostClassification(_: Result, form: FormData): Promise<Result> {
  const parsed = classification.safeParse({ id: form.get("id"), stage: form.get("stage"), face: form.get("face") });
  if (!parsed.success) return { ok: false, message: "Revisá la clasificación." };

  const user = await requireUser();
  const db = asContentAnalytics(await createClient());
  const { id, stage, face } = parsed.data;
  const { data: post, error: lookupError } = await db.from("brand_posts")
    .select("kind, brand_accounts!inner(platform)")
    .eq("id", id).eq("owner_id", user.id).eq("brand_accounts.platform", "INSTAGRAM").maybeSingle();
  if (lookupError || !post) return { ok: false, message: "No se pudo encontrar esta pieza de Instagram." };

  const { error, data } = await db.from("brand_posts")
    .update({
      editorial_stage: stage || null,
      face_visible: !videoKinds.has(post.kind) || !face ? null : face === "yes",
    })
    .eq("id", id).eq("owner_id", user.id).eq("kind", post.kind).select("id").maybeSingle();
  if (error || !data) return { ok: false, message: "No se pudo guardar la clasificación. Volvé a intentar." };

  revalidatePath(`/marca/contenido/${id}`);
  revalidatePath("/leads/agencia/contenido");
  revalidatePath("/leads/objetivo");
  return { ok: true, message: "Clasificación guardada." };
}