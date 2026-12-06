"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { runChatAssistant } from "@/lib/chats/assistant";
import { currentAssistant } from "@/lib/chats/attention";
import { asChats } from "@/lib/chats/db";
import { getHuaweiMaasApiKey } from "@/lib/leads/ai/key";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

export async function setChatAssistant(accountId: string, enabled: boolean) {
  const user = await getCurrentUser();
  if (!user || !z.uuid().safeParse(accountId).success || typeof enabled !== "boolean") {
    return { ok: false, message: "No se encontró la cuenta." };
  }
  if (enabled) {
    const key = await getHuaweiMaasApiKey();
    if (!key.ok) return key;
  }
  const { data, error } = await asChats(await createClient()).from("channel_accounts")
    .update({ chat_assistant_enabled: enabled }).eq("id", accountId).eq("owner_id", user.id)
    .eq("channel", "INSTAGRAM").select("id").maybeSingle();
  if (error || !data) return { ok: false, message: "No se pudo cambiar el asistente de esta cuenta." };
  revalidatePath("/configuracion");
  revalidatePath("/leads/chats");
  revalidatePath("/leads/objetivo");
  return { ok: true, message: enabled ? "Asistente activado." : "Asistente pausado." };
}

export async function analyzeChatFollowUp(conversationId: string) {
  const user = await getCurrentUser();
  if (!user || !z.uuid().safeParse(conversationId).success) {
    return { ok: false as const, message: "No se encontró el chat." };
  }
  const db = asChats(await createClient());
  const { data: conversation } = await db.from("conversations")
    .select("id, owner_id, channel_account_id, last_message_at")
    .eq("id", conversationId).eq("channel", "INSTAGRAM").eq("status", "ACTIVA").maybeSingle();
  if (!conversation) return { ok: false as const, message: "No tenés acceso a este chat activo." };
  const { data: account } = await db.from("channel_accounts").select("chat_assistant_enabled")
    .eq("id", conversation.channel_account_id).maybeSingle();
  if (!account?.chat_assistant_enabled) return { ok: false as const, message: "El asistente está pausado." };

  try {
    const status = await runChatAssistant(asChats(createAdminClient()), {
      id: conversation.id, ownerId: conversation.owner_id, accountId: conversation.channel_account_id,
    });
    const [{ data: review }, { data: latest }] = await Promise.all([
      db.from("chat_assistant_reviews")
        .select("source_at, decision, reason, draft, tags, follow_up_at").eq("conversation_id", conversation.id).maybeSingle(),
      db.from("conversations").select("last_message_at").eq("id", conversation.id).maybeSingle(),
    ]);
    const current = currentAssistant(review, latest?.last_message_at ?? null);
    if (current) return { ok: true as const, review: current };
    return {
      ok: false as const,
      message: status === "error"
        ? "No se pudo completar el análisis. Revisá Huawei Cloud MaaS en Configuración."
        : "El análisis todavía no está disponible. Puede estar en curso, faltar un mensaje de texto o haberse alcanzado el límite diario.",
    };
  } catch {
    return { ok: false as const, message: "El asistente no está disponible en este entorno." };
  }
}
