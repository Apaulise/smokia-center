import { cache } from "react";

import { analyzeContent, contentWindow, type ContentFilters } from "@/lib/brand/content-analytics";
import { asContentAnalytics } from "@/lib/brand/content-analytics-db";
import { EDITABLE_STATUSES } from "@/lib/brand/planner/schema";
import { getBrandAccountSummary, getBrandContentLibrary, getBrandMetricsTimeline } from "@/lib/brand/queries";
import { missingCrm, readCrmPages } from "@/lib/crm/db";
import { addDaysIso, todayIso } from "@/lib/leads/calendar";
import { createClient } from "@/lib/supabase/server";

export const editorialLimit = 15;

function sumPresent(values: (number | null)[]) {
  const present = values.filter((value): value is number => value !== null);
  return present.length ? present.reduce((sum, value) => sum + value, 0) : null;
}

export async function getAgencyContentReport(window: ReturnType<typeof contentWindow>, filters: ContentFilters) {
  const db = asContentAnalytics(await createClient());
  const [account, timeline, snapshots] = await Promise.all([
    getBrandAccountSummary("INSTAGRAM", window.days),
    getBrandMetricsTimeline("INSTAGRAM", window.days),
    readCrmPages((start, end) => db.rpc("agency_instagram_content_snapshots", {
      p_from: window.from,
      p_to: window.to,
      p_as_of: window.snapshotDay,
    }).order("post_id").range(start, end)),
  ]);
  return {
    account,
    timeline,
    content: snapshots.error ? null : analyzeContent(snapshots.data, filters),
    missing: missingCrm(snapshots.error),
    dailyReachSum: sumPresent(timeline.map((point) => point.reach)),
    dailyInteractionsSum: sumPresent(timeline.map((point) => point.total_interactions)),
    followersChange: account?.followers_count != null && account?.followers_at_oldest != null
      ? account.followers_count - account.followers_at_oldest
      : null,
  };
}

// Preserve the Agency overview contract while the analytics migration rolls out.
export const getAgencyContentMetrics = cache(async (days: 7 | 30 | 90) => {
  const metrics = await getAgencyContentReport(contentWindow(days), {
    kind: null, face: null, stage: null, rank: "views",
  });
  if (metrics.content) {
    const { count, metrics: { views } } = metrics.content;
    return { ...metrics, posts: count, totalViews: views.observed ? views.total : null };
  }
  const posts = await getBrandContentLibrary("INSTAGRAM", { dateFrom: addDaysIso(todayIso(), 1 - days), sort: "views" });
  return { ...metrics, posts: posts.length, totalViews: sumPresent(posts.map((post) => post.views)) };
});

export async function getEditorialBoard() {
  const db = await createClient();
  const base = () => db.from("brand_content_items")
    .select("id,title,status,kind,objective,scheduled_for", { count: "exact" })
    .eq("platform", "INSTAGRAM").is("published_at", null);

  const [columns, planned] = await Promise.all([
    Promise.all(EDITABLE_STATUSES.map(async (status) => {
      const { data, count, error } = await base().eq("status", status).is("scheduled_for", null)
        .order("created_at", { ascending: false }).order("id").limit(editorialLimit);
      if (error) throw new Error("No se pudo cargar el tablero editorial.");
      return { status, items: data ?? [], count: count ?? 0 };
    })),
    base().in("status", EDITABLE_STATUSES).not("scheduled_for", "is", null)
      .order("scheduled_for").order("id").limit(editorialLimit),
  ]);
  if (planned.error) throw new Error("No se pudieron cargar las piezas con fecha.");
  return { columns, scheduled: planned.data ?? [], scheduledCount: planned.count ?? 0 };
}
