import { telegramConfig } from "@/lib/crm/telegram/config";
import { asTelegram } from "@/lib/crm/telegram/db";
import { pairingHash, parseTelegramPairing } from "@/lib/crm/telegram/transport";
import { safeEqual } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const config = telegramConfig();
  if (config.mode !== "live") return new Response(null, { status: 404 });
  const verified = request.headers.get("x-telegram-bot-api-secret-token");
  if (!verified || !safeEqual(verified, config.webhookSecret)) return new Response(null, { status: 401 });

  const pair = parseTelegramPairing(await request.json().catch(() => null));
  if (!pair) return new Response(null, { status: 204 });

  const { error } = await asTelegram(createAdminClient()).rpc("crm_telegram_pair_finish", {
    p_hash: pairingHash(pair.token),
    p_chat: pair.chatId,
  });
  if (error) return new Response(null, { status: 503 });
  return new Response(null, { status: 204 });
}
