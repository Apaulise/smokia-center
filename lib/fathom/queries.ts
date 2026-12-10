import "server-only";

import { missingCrm, readCrmPages } from "@/lib/crm/db";
import { createClient } from "@/lib/supabase/server";
import type { MeetingContext } from "./model";

export async function listMeetingNotes({ kind, id }: MeetingContext) {
  const db = await createClient();
  const column = kind === "lead" ? "lead_id" : "client_id";
  const result = await readCrmPages((from, to) => db.from("crm_meeting_notes")
    .select("id,recording_id,stage,title,meeting_at,fathom_url,summary,action_items,client_id,appointment_id")
    .eq(column, id).order("meeting_at", { ascending: false }).order("id").range(from, to));
  return { notes: result.data, missing: missingCrm(result.error), error: Boolean(result.error) };
}

export async function listMeetingCalls({ kind, id }: MeetingContext) {
  const db = await createClient();
  const result = await readCrmPages((from, to) => db.rpc("crm_context_calls", { p_kind: kind, p_id: id })
    .order("starts_at", { ascending: false }).order("id").range(from, to));
  return { calls: result.data, error: Boolean(result.error) };
}
