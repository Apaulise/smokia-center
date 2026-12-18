"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { asChats } from "@/lib/chats/db";
import { decrypt, encrypt } from "@/lib/crypto";
import { createClient, requireUser } from "@/lib/supabase/server";
import { DeliveryFailure, eventBody, hookKey, hookSchema, notifyOpenBot } from "@/lib/openbot/intervention";

export async function alterAlert(account: string, action: "save" | "test" | "remove", target?: unknown) {
  const user = await requireUser();
  const db = await createClient();
  if (!z.uuid().safeParse(account).success || !["save", "test", "remove"].includes(action) || process.env.VERCEL_ENV !== "production") {
    return { ok: false, message: "Disponible en producción para cuentas de Instagram activas." };
  }
  // El usuario puede configurar sólo sus propias alertas sobre cuentas visibles por RLS.
  const { data } = await asChats(db).from("channel_accounts").select("id").eq("id", account)
    .eq("channel", "INSTAGRAM").eq("status", "ACTIVA").maybeSingle();
  if (!data) return { ok: false, message: "No se encontró la cuenta." };
  const key = hookKey(account);
  const binding = user.id + ":" + key;
  try {
    if (action === "remove") {
      const { error } = await db.from("settings").delete().eq("key", key).eq("owner_id", user.id);
      if (error) throw error;
      return { ok: true, message: "Avisos desconectados. Se mantienen las pausas." };
    }
    if (action === "test") {
      const { data: row } = await db.from("settings").select("value_encrypted")
        .eq("key", key).eq("owner_id", user.id).single();
      if (!row) throw new Error();
      target = JSON.parse(decrypt(row.value_encrypted, binding));
    }
    const parsed = hookSchema.safeParse(target);
    if (!parsed.success) return { ok: false, message: "Verificá la URL de OpenBot sin secreto y la clave de firma whsec_." };
    const id = randomUUID();
    await notifyOpenBot(parsed.data, id, eventBody(null, id, new Date().toISOString()));
    if (action === "save") {
      const { error } = await db.from("settings").upsert({
        owner_id: user.id, key, value_encrypted: encrypt(JSON.stringify(parsed.data), binding),
      }, { onConflict: "owner_id,key" });
      if (error) throw error;
    }
    return { ok: true, message: "OpenBot recibió la prueba. Verificá la entrega en tu chat privado de Telegram." };
  } catch (error) {
    return { ok: false, message: error instanceof DeliveryFailure
      ? "OpenBot no confirmó la prueba" + (error.status ? " (HTTP " + error.status + ")." : ".")
      : "No se pudo completar la operación. Verificá la configuración." };
  }
}
