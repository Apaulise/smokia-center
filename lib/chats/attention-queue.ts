import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { AttentionCase, AttentionChange, AttentionFilter, AttentionKind, AttentionTag } from "@/lib/chats/attention-case";

type QueueSchema = {
  public: {
    Tables: {
      chat_attention_cases: {
        Row: Omit<AttentionCase, "conversation" | "source_message"> & { created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      chat_attention_record: {
        Args: { p_account: string; p_conversation: string; p_message: string; p_kind: AttentionKind; p_reason: string; p_draft: string | null; p_tags: string[] };
        Returns: void;
      };
      chat_attention_update: { Args: { p_case: string; p_change: AttentionChange }; Returns: boolean };
    };
  };
};

function asQueue(client: Awaited<ReturnType<typeof createClient>>) {
  return client as unknown as import("@supabase/supabase-js").SupabaseClient<QueueSchema>;
}

export async function readAttentionCases(user: string, filter: AttentionFilter, tag: AttentionTag | undefined, person?: string, offset = 0) {
  const size = 30;
  let query = asQueue(await createClient()).from("chat_attention_cases")
    .select("id,conversation_id,kind,reason,draft,tags,claimed_by,resolved_by,resolved_at,source_at,conversation:conversations!inner(participant_handle,participant_name,last_message_preview),source_message:messages(body,deleted)")
    .eq("conversation.status", "ACTIVA")
    .order("created_at", { ascending: filter !== "resueltos" }).order("id").range(offset, offset + size);
  query = filter === "resueltos" ? query.not("resolved_at", "is", null) : query.is("resolved_at", null);
  if (filter === "mios") query = query.eq("claimed_by", user);
  if (filter === "sin-responsable") query = query.is("claimed_by", null);
  if (person) query = query.eq(filter === "resueltos" ? "resolved_by" : "claimed_by", person);
  if (tag) query = query.contains("tags", [tag]);
  const { data, error } = await query.overrideTypes<AttentionCase[], { merge: false }>();
  return { cases: data?.slice(0, size) ?? [], hasMore: (data?.length ?? 0) > size, pageSize: size, error };
}

export async function recordAttentionCase(input: { account: string; chat: string; message: string; kind: AttentionKind; reason: string; draft: string | null; tags: string[] }) {
  const { error } = await asQueue(createAdminClient()).rpc("chat_attention_record", {
    p_account: input.account, p_conversation: input.chat, p_message: input.message, p_kind: input.kind,
    p_reason: input.reason, p_draft: input.draft, p_tags: input.tags,
  });
  if (error) console.error("No se pudo guardar la derivación de Instagram.", error.code);
  return !error;
}

export async function updateAttentionCase(id: string, change: AttentionChange) {
  return asQueue(await createClient()).rpc("chat_attention_update", { p_case: id, p_change: change });
}
