import { z } from "zod";

import { ChatPilot } from "@/components/leads/chats/chat-pilot";
import { getPilotConnection, pilotConversations, readPilotMessages, readPilotResource } from "@/lib/chats/pilot-data";
import { readPilotHumanHistory } from "@/lib/chats/pilot-history-data";
import { readPilotHubStatus } from "@/lib/chats/pilot-hub";
import { pilotTrialChatIds } from "@/lib/chats/pilot";
import { readPilotFeedback } from "@/lib/chats/pilot-training-store";
import { getCurrentUser } from "@/lib/supabase/server";

export async function InstagramPilot({ selectedId }: { selectedId?: string }) {
  const [{ db, account, error, refreshedAt }, user] = await Promise.all([getPilotConnection(), getCurrentUser()]);
  if (!account) {
    return (
      <div className="mx-auto grid max-w-3xl gap-3 p-6">
        <h1 className="text-2xl font-semibold">Piloto de Instagram</h1>
        <p className="text-lm-ink-2">{error ? "No se pudo leer la conexión de Instagram." : "Esta cuenta de Instagram todavía no está disponible para tu usuario del CRM."}</p>
      </div>
    );
  }

  const conversations = pilotConversations(db, account.id);
  const [list, detail, feedback, history] = await Promise.all([
    conversations.order("last_message_at", { ascending: false, nullsFirst: false }).limit(100),
    z.uuid().safeParse(selectedId).success
      ? pilotConversations(db, account.id).eq("id", selectedId!).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    readPilotFeedback(account.id).catch(() => null),
    user ? readPilotHumanHistory(db, account.id, user.id).catch(() => null) : null,
  ]);
  const trialEnabled = Boolean(detail.data && pilotTrialChatIds().includes(detail.data.id));
  const [thread, resource, hub] = detail.data ? await Promise.all([
    readPilotMessages(db, detail.data.id, 60),
    readPilotResource(db, account.id, detail.data.source_automation_id),
    trialEnabled && process.env.CHAT_PILOT_HUB_TOKEN ? readPilotHubStatus(detail.data.id) : null,
  ]) : [{ messages: [], error: false }, null, null];
  return <ChatPilot
    account={account.handle ?? "Instagram"}
    conversations={list.data ?? []}
    selected={detail.data}
    trialEnabled={trialEnabled}
    hub={hub}
    messages={thread.messages}
    resource={resource?.title ?? null}
    feedback={feedback ?? []}
    history={history ? { replies: history.replies, conversations: history.conversations, examples: history.examples.length } : null}
    readError={Boolean(list.error || detail.error || thread.error || !feedback)}
    refreshedAt={refreshedAt}
  />;
}
