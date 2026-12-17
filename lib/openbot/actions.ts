"use server";

import { revalidatePath } from "next/cache";
import { isAllowedEmail } from "@/lib/auth/allowlist";
import { issueOpenBot, OPENBOT_KEY } from "@/lib/openbot/credential";
import { createClient, requireUser } from "@/lib/supabase/server";

export async function openBotStatus() {
  const user = await requireUser();
  const db = await createClient();
  const { data, error } = await db.from("settings").select("id")
    .eq("owner_id", user.id).eq("key", OPENBOT_KEY).maybeSingle();
  return error ? null : Boolean(data);
}

export async function changeOpenBotAccess(action: "create" | "revoke") {
  const user = await requireUser();
  if (!user.email || !isAllowedEmail(user.email)) throw new Error("No autorizado.");
  const db = await createClient();
  let token: string | null = null;
  if (action === "create") {
    // INSERT impide reemplazar un token activo desde una segunda pestaña.
    const issued = issueOpenBot(user.id, user.email);
    const { error } = await db.from("settings").insert(issued.row);
    if (error) throw new Error("No se pudo crear el token.");
    token = issued.token;
  } else if (action === "revoke") {
    const { error } = await db.from("settings").delete().eq("owner_id", user.id).eq("key", OPENBOT_KEY);
    if (error) throw new Error("No se pudo revocar el token.");
  } else {
    throw new Error("Acción inválida.");
  }
  revalidatePath("/configuracion");
  return token;
}
