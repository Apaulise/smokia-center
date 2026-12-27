import { createHmac } from "node:crypto";
import type { ChatsClient } from "@/lib/chats/db";

// Solo devolver el canal después de autorizar la lectura del hilo con RLS.
// El aviso nunca incluye mensajes, identificadores, etiquetas ni datos de contacto.
export function dmTopic(id: string) {
  const key = process.env.APP_ENCRYPTION_KEY;
  if (!key) return undefined;
  return "wake-" + createHmac("sha256", key).update("dm-wake-v1:" + id).digest("hex");
}

export async function wakeThread(db: ChatsClient, id: string, upstream: number, storage: number) {
  const topic = dmTopic(id);
  if (!topic) return;
  const channel = db.channel(topic);
  try {
    const result = await channel.httpSend("wake", { upstream, storage }, { timeout: 1800 });
    if (!result.success) console.warn("inbox.signal", result.status);
  } finally {
    await db.removeChannel(channel);
  }
}
