import { cache } from "react";

import { EDITABLE_STATUSES } from "@/lib/brand/planner/schema";
import { getBrandAccountSummary, getBrandContentLibrary, getBrandMetricsTimeline } from "@/lib/brand/queries";
import { addDaysIso, todayIso } from "@/lib/leads/calendar";
import { createClient } from "@/lib/supabase/server";

export const editorialLimit = 15;

function sumPresent(values: (number | null)[]) {
  const present = values.filter((value): value is number => value !== null);
  return present.length ? present.reduce((sum, value) => sum + value, 0) : null;
}

export const getAgencyContentMetrics = cache(async (days: 7 | 30 | 90) => {
  const [account, timeline, posts] = await Promise.all([
    getBrandAccountSummary("INSTAGRAM", days),
    getBrandMetricsTimeline("INSTAGRAM", days),
    getBrandContentLibrary("INSTAGRAM", { dateFrom: addDaysIso(todayIso(), 1 - days), sort: "views" }),
  ]);
  return {
    account,
    timeline,
    totalViews: sumPresent(posts.map((post) => post.views)),
    dailyReachSum: sumPresent(timeline.map((point) => point.reach)),
    dailyInteractionsSum: sumPresent(timeline.map((point) => point.total_interactions)),
    followersChange: account?.followers_count != null && account?.followers_at_oldest != null
      ? account.followers_count - account.followers_at_oldest
      : null,
    posts: posts.length,
    ranking: posts.filter((post) => post.views != null).slice(0, 5),
    capped: posts.length === 500,
  };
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
