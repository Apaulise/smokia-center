import "server-only";

import { asChats } from "@/lib/chats/db";
import { telegramConfig } from "@/lib/crm/telegram/config";
import { asTelegram } from "@/lib/crm/telegram/db";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

export async function getTelegramAlertsSettings() {
  const user = await getCurrentUser();
  const mode = telegramConfig().mode;
  if (!user) return { ready: false, mode, status: null, accounts: [] };
  const db = await createClient();
  const [settings, accounts] = await Promise.all([
    asTelegram(db).rpc("crm_telegram_status"),
    asChats(db).from("channel_accounts").select("id, handle, display_name")
      .eq("owner_id", user.id).eq("channel", "INSTAGRAM").eq("status", "ACTIVA")
      .order("created_at"),
  ]);
  return {
    ready: !settings.error && !accounts.error,
    mode,
    status: settings.data?.[0] ?? null,
    accounts: accounts.data ?? [],
  };
}
