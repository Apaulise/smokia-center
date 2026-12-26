import { Suspense } from "react";
import { ImportAnalysisBanner } from "@/components/brand/planner/import-analysis-banner";
import { PlannerView } from "@/components/brand/planner/planner-view";
import { WeekSummaryStrip } from "@/components/brand/planner/week-summary";
import { ContentAttribution } from "@/components/leads/execution/content-attribution";
import { Crumbs } from "@/components/ui/card";
import { HeaderBar } from "@/components/ui/page-header";
import { PeriodNav, ViewToggle, type CalendarView } from "@/components/shell/calendar-nav";
import { getLinkablePosts } from "@/lib/brand/goals/queries";
import { getImportAnalysisCounts, getPlannerItem, getPlannerItemsInRange, getItemChoices, getUnscheduledItems } from "@/lib/brand/planner/queries";
import { summarizeWeek } from "@/lib/brand/planner/week";
import { getBrandPostClassifications } from "@/lib/brand/queries";
import {
  addDaysIso,
  addMonthsIso,
  isoDateToUtcInstant,
  monthGridDays,
  monthLabel,
  startOfMonthIso,
  startOfWeekIso,
  todayIso,
  weekDays,
  weekLabel,
} from "@/lib/leads/calendar";
import { createClient, requireUser } from "@/lib/supabase/server";

export const metadata = { title: "Planificador" };

// Publicar es una Server Action de esta página, y Instagram procesa el video
// antes de contestar: el maxDuration de la página es el de la publicación.
export const maxDuration = 60;

const PLATFORM = "INSTAGRAM" as const;
const BASE_PATH = "/marca/planificador";
const VIEWS: CalendarView[] = ["mes", "semana"];

type SearchParams = { view?: string; date?: string; pieza?: string };

/** /marca/planificador (Plans/03 §3.7): el pipeline de contenido sobre un calendario, con publicación. */
export default async function PlanificadorPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const view: CalendarView = params.view === "semana" ? "semana" : "mes";
  const today = todayIso();
  const anchor = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;

  const isWeek = view === "semana";
  const monthStart = startOfMonthIso(anchor);
  const weekStart = startOfWeekIso(anchor);
  const days = isWeek ? weekDays(weekStart) : monthGridDays(monthStart);

  const [user, supabase] = await Promise.all([requireUser(), createClient()]);

  const focusedId = typeof params.pieza === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.pieza) ? params.pieza : null;
  const [items, unscheduled, choices, classifications, account, linkablePosts, focusedItem] = await Promise.all([
    getPlannerItemsInRange(PLATFORM, isoDateToUtcInstant(days[0]), isoDateToUtcInstant(addDaysIso(days[days.length - 1], 1))),
    getUnscheduledItems(PLATFORM),
    getItemChoices(PLATFORM),
    getBrandPostClassifications(PLATFORM),
    supabase.from("brand_accounts").select("username").eq("platform", PLATFORM).limit(1).maybeSingle(),
    getLinkablePosts(PLATFORM),
    focusedId ? getPlannerItem(PLATFORM, focusedId) : null,
  ]);

  // La semana que se resume: la que se está mirando, o en la vista de mes la de hoy (si está en la grilla)
  // o la primera del mes. Todas caen dentro de los días ya cargados, así que no hace falta otra consulta.
  const summaryDays = isWeek ? days : days.includes(today) ? weekDays(today) : weekDays(monthStart);
  const summary = summarizeWeek(items, summaryDays);
  const hasWinners = Object.values(classifications).some((result) => result.classification.startsWith("GANADOR"));

  const planned = items.filter((item) => item.status !== "PUBLICADO").length;
  const eyebrow = `${items.length} ${items.length === 1 ? "PIEZA" : "PIEZAS"} · ${planned} ${planned === 1 ? "PLANIFICADA" : "PLANIFICADAS"}`;

  return (
    <>
      <HeaderBar breadcrumb={<Crumbs items={[{ label: "Marca personal" }, { label: "Planificador" }]} />} />

      <PlannerView
        key={focusedItem?.id ?? "calendar"}
        focusedItem={focusedItem}
        platform={PLATFORM}
        ownerId={user.id}
        accountUsername={account.data?.username ?? null}
        mode={view === "semana" ? "semana" : "mes"}
        days={days}
        currentMonth={isWeek ? undefined : monthStart.slice(0, 7)}
        today={today}
        items={items}
        unscheduled={unscheduled}
        choices={choices}
        linkablePosts={linkablePosts}
        importBanner={<Suspense fallback={null}><ImportStatus /></Suspense>}
        title={isWeek ? weekLabel(days) : monthLabel(monthStart)}
        eyebrow={eyebrow}
        nav={
          <PeriodNav
            basePath={BASE_PATH}
            view={view}
            prev={isWeek ? addDaysIso(weekStart, -7) : addMonthsIso(monthStart, -1)}
            next={isWeek ? addDaysIso(weekStart, 7) : addMonthsIso(monthStart, 1)}
            today={today}
          />
        }
        toggle={<ViewToggle basePath={BASE_PATH} view={view} date={anchor} views={VIEWS} />}
        strip={
          <>
            <WeekSummaryStrip summary={summary} weekLabel={weekLabel(summaryDays)} hasWinners={hasWinners} />
            <ContentAttribution days={30} compact />
          </>
        }
      />
    </>
  );
}

async function ImportStatus() {
  const counts = await getImportAnalysisCounts(PLATFORM);
  return <ImportAnalysisBanner pending={counts.pending} failed={counts.failed} />;
}
