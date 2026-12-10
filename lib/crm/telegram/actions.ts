"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { telegramConfig } from "@/lib/crm/telegram/config";
import { asTelegram } from "@/lib/crm/telegram/db";
import { pairingHash } from "@/lib/crm/telegram/transport";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

type Feedback = { ok: boolean; message: string; pairUrl?: string } | null;
const PATH = "/configuracion";
const UNAVAILABLE = { ok: false, message: "La conexión a Telegram todavía no está disponible." };
const LOGIN = { ok: false, message: "Volvé a iniciar sesión para cambiar las alertas." };

export async function startTelegramPairing(): Promise<Feedback> {
  const user = await getCurrentUser();
  if (!user) return LOGIN;
  const config = telegramConfig();
  if (config.mode !== "live") return UNAVAILABLE;

  const token = randomBytes(24).toString("base64url");
  const { data, error } = await asTelegram(await createClient())
    .rpc("crm_telegram_pair_start", { p_hash: pairingHash(token) });
  if (error || !data) return { ok: false, message: "No se pudo crear el enlace de conexión." };
  return {
    ok: true,
    message: "Abrí el enlace y tocá Iniciar en Telegram. Después volvé al CRM y actualizá el estado. El enlace vence en 10 minutos.",
    pairUrl: `https://t.me/${config.username}?start=${token}`,
  };
}

export async function saveTelegramAlerts(_previous: Feedback, data: FormData): Promise<Feedback> {
  if (!await getCurrentUser()) return LOGIN;
  const operation = data.get("operation");
  const db = asTelegram(await createClient());
  if (operation === "unlink") {
    const { error } = await db.rpc("crm_telegram_unlink");
    if (error) return { ok: false, message: "No se pudo desvincular Telegram." };
    revalidatePath(PATH);
    return { ok: true, message: "Telegram desvinculado." };
  }
  if (operation === "pause") {
    const { error } = await db.rpc("crm_telegram_pause");
    if (error) return { ok: false, message: "No se pudieron pausar las alertas." };
    revalidatePath(PATH);
    return { ok: true, message: "Alertas pausadas." };
  }
  if (telegramConfig().mode !== "live") return UNAVAILABLE;
  const account = z.union([z.uuid(), z.literal("")]).safeParse(data.get("account") ?? "");
  if (!account.success || operation !== "enable") {
    return { ok: false, message: "Configuración de alertas inválida." };
  }
  const calls = data.has("calls");
  const tasks = data.has("tasks");
  if (!account.data && !calls && !tasks) {
    return { ok: false, message: "Elegí al menos un tipo de alerta." };
  }
  const { data: saved, error } = await db.rpc("crm_telegram_configure", {
    p_account: account.data || null, p_calls: calls, p_tasks: tasks,
  });
  if (error || !saved) return { ok: false, message: "No se pudo guardar. Revisá la conexión y la cuenta de Instagram elegida." };
  revalidatePath(PATH);
  return { ok: true, message: "Preferencias guardadas. Alertas activas." };
}
