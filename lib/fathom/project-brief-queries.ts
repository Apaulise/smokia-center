import "server-only";

import { readCrmPages } from "@/lib/crm/db";
import { createClient } from "@/lib/supabase/server";
import type { MeetingContext } from "./model";
import { projectBrief, type ProjectBrief } from "./project-brief";
import { asFathomCrm } from "./project-brief-db";

export type SavedProjectBrief = { brief: ProjectBrief; version: string; projectId: string | null };
type BriefRowFields = { brief: unknown; edit_version: string; project_id: string | null };

function readBrief(row: BriefRowFields): SavedProjectBrief | null {
  const parsed = projectBrief.safeParse(row.brief);
  return parsed.success ? { brief: parsed.data, version: row.edit_version, projectId: row.project_id } : null;
}

export async function listMeetingBriefs({ kind, id }: MeetingContext) {
  const db = asFathomCrm(await createClient());
  const column = kind === "lead" ? "lead_id" : "client_id";
  const { data, error } = await readCrmPages((from, to) => db.from("crm_fathom_project_briefs")
    .select("note_id,brief,edit_version,project_id,crm_meeting_notes!inner(id)")
    .eq(`crm_meeting_notes.${column}`, id).order("note_id").range(from, to));
  const briefs = new Map<string, SavedProjectBrief>();
  for (const row of data) {
    const saved = readBrief(row);
    if (saved) briefs.set(row.note_id, saved);
  }
  return { briefs, available: !error };
}

export async function getProjectSourceBrief(projectId: string) {
  const db = asFathomCrm(await createClient());
  const { data } = await db.from("crm_fathom_project_briefs")
    .select("brief,edit_version,project_id,crm_meeting_notes!inner(id,title,client_id,fathom_url)")
    .eq("project_id", projectId).maybeSingle();
  if (!data) return null;
  const saved = readBrief(data);
  return saved && data.crm_meeting_notes ? { brief: saved.brief, source: data.crm_meeting_notes } : null;
}
