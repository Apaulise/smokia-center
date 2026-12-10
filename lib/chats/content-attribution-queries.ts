import "server-only";

import { z } from "zod";

import { editorialStages, type ContentFilters } from "@/lib/brand/content-analytics";
import { asContentAnalytics } from "@/lib/brand/content-analytics-db";
import { asChats } from "@/lib/chats/db";
import { missingCrm } from "@/lib/crm/db";
import { addDaysIso, isoDateToUtcInstant, todayIso } from "@/lib/leads/calendar";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

const counts = z.object({
  dms: z.number(),
  replied: z.number(),
  leads: z.number(),
  qualified: z.number(),
  booked: z.number(),
  attended: z.number(),
  won: z.number(),
});

const row = counts.extend({
  account_id: z.string(),
  account_handle: z.string().nullable(),
  platform_post_id: z.string().nullable(),
  post_id: z.string().nullable(),
  caption: z.string().nullable(),
  permalink: z.string().nullable(),
  evidence: z.array(z.object({
    conversation_id: z.string(),
    kind: z.enum(["comment", "automation_dm", "workflow", "unknown"]),
    acquired_at: z.string(),
    archived: z.boolean(),
    lead_id: z.string().nullable(),
    appointment_at: z.string().nullable(),
    client_id: z.string().nullable(),
  })),
});

const funnel = z.object({
  rows: z.array(row),
  totals: counts.extend({ unknown: z.number() }),
  total_rows: z.number(),
});

const commercialBreakdown = z.object({
  dms: z.number(),
  leads: z.number(),
  opportunities: z.number(),
  booked: z.number(),
  won: z.number(),
});

export const commercialStages = [...editorialStages, "unknown", "unattributed"] as const;
const agencyFunnel = funnel.extend({ by_stage: z.record(z.enum(commercialStages), commercialBreakdown) });

export async function getAgencyContentAttribution(
  from: string,
  to: string,
  { kind, face, stage }: ContentFilters,
) {
  const result = await asContentAnalytics(await createClient()).rpc("instagram_content_funnel_report", {
    p_from: from,
    p_to: to,
    ...(kind ? { p_kind: kind } : {}),
    ...(face ? { p_face: face } : {}),
    ...(stage ? { p_stage: stage } : {}),
  });
  const parsed = agencyFunnel.safeParse(result.data);
  return { report: parsed.success ? parsed.data : null, missing: missingCrm(result.error) };
}

export type ContentAttributionRow = z.infer<typeof row>;

export async function getContentAttribution(days: number, post?: string) {
  const user = await getCurrentUser();
  if (!user) return { report: null, missing: false };
  const now = new Date();
  const from = isoDateToUtcInstant(addDaysIso(todayIso(now), 1 - days));
  const result = await asChats(await createClient()).rpc("instagram_content_funnel", {
    p_from: from,
    p_to: now.toISOString(),
    ...(post ? { p_post: post } : {}),
  });
  const parsed = funnel.safeParse(result.data);
  return { report: parsed.success ? parsed.data : null, missing: missingCrm(result.error) };
}
