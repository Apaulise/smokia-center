"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { updateAttentionCase } from "@/lib/chats/attention-queue";
import { getCurrentUser } from "@/lib/supabase/server";

const input = z.object({ id: z.uuid(), change: z.enum(["take", "release", "resolve"]) });

export async function changeAttention(inputData: unknown) {
  const parsed = input.safeParse(inputData);
  if (!parsed.success) return { ok: false, message: "La acción dejó de estar disponible." };
  if (!await getCurrentUser()) return { ok: false, message: "Volvé a ingresar para gestionar el caso." };
  const { error, data } = await updateAttentionCase(parsed.data.id, parsed.data.change);
  if (error) return { ok: false, message: "No se pudo guardar el cambio. Volvé a intentar." };
  revalidatePath("/leads/chats/atencion");
  return data
    ? { ok: true, message: "" }
    : { ok: false, message: "El caso cambió. Revisá el estado actualizado." };
}
