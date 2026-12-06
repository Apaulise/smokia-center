import "server-only";

import { ATTENTION_PERIODS, type AttentionPeriod } from "@/lib/chats/attention";
import { asChats, type ChatAttentionMetric } from "@/lib/chats/db";
import { missingCrm } from "@/lib/crm/db";
import { getTeamDirectory } from "@/lib/leads/team/queries";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

export async function getChatAttention(period: AttentionPeriod) {
  const user = await getCurrentUser();
  if (!user) return { rows: [], missing: false, error: false };
  const until = new Date();
  const since = new Date(until.getTime() - ATTENTION_PERIODS[period] * 86_400_000);
  const db = asChats(await createClient());
  const [result, members] = await Promise.all([
    db.rpc("chat_attention_metrics", { p_from: since.toISOString(), p_to: until.toISOString() }),
    getTeamDirectory().catch(() => []),
  ]);
  const names = new Map(members.map(({ ownerId, name }) => [ownerId, name]));
  names.set(user.id, "Vos");
  const metrics = new Map((result.data ?? []).map((row) => [row.user_id, row]));
  for (const userId of names.keys()) {
    if (metrics.has(userId)) continue;
    const row: ChatAttentionMetric = {
      user_id: userId, messages: 0, conversations: 0, negocio: 0, agenda: 0, curioso: 0, seguimiento: 0,
    };
    metrics.set(userId, row);
  }
  return {
    rows: [...metrics.values()].map((row) => ({
      ...row, name: names.get(row.user_id) ?? "Otro usuario del CRM",
    })),
    missing: missingCrm(result.error),
    error: Boolean(result.error),
  };
}

export async function getChatAssistantAccounts() {
  const user = await getCurrentUser();
  if (!user) return { accounts: [], ready: true };
  const { data, error } = await asChats(await createClient()).from("channel_accounts")
    .select("id, handle, chat_assistant_enabled").eq("owner_id", user.id)
    .eq("channel", "INSTAGRAM").eq("status", "ACTIVA").order("created_at");
  return { accounts: data ?? [], ready: !error };
}
