import { CalendarDays } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { EditorialStageControl, NewEditorialIdea } from "@/components/agency/editorial-controls";
import { AgencyPanel, AgencyPanelLoading } from "@/components/agency/panel";
import { ButtonLink } from "@/components/ui/button";
import { LiveFilterBar } from "@/components/ui/live-filter-bar";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";
import { Spotlight } from "@/components/ui/spotlight";
import { TabLink, Tabs } from "@/components/ui/tabs";
import { editorialLimit, getEditorialBoard } from "@/lib/agency/content";
import {
  contentKinds,
  contentMetricLabels,
  contentMetrics,
  contentWindow,
  editorialStageLabels,
  editorialStages,
  faceLabels,
  faceOptions,
  parseContentFilters,
} from "@/lib/brand/content-analytics";
import { KIND_LABEL, OBJECTIVE_LABEL, STATUS_LABEL } from "@/lib/brand/planner/schema";
import { isoDateOf, timeOfDay } from "@/lib/leads/calendar";

import { ContentCommercial, ContentPerformance } from "./report";

export const metadata = { title: "Contenido de la agencia" };

const PATH = "/leads/agencia/contenido";
const PLANNER = "/marca/planificador";
const formatDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeZone: "America/Argentina/Buenos_Aires" });

export default async function AgencyContentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const days = params.periodo === "7" ? 7 : params.periodo === "90" ? 90 : 30;
  const filters = parseContentFilters(params);
  const window = contentWindow(days);
  const query = new URLSearchParams();
  if (filters.kind) query.set("formato", filters.kind);
  if (filters.face) query.set("cara", filters.face);
  if (filters.stage) query.set("etapa", filters.stage);
  if (filters.rank !== "views") query.set("orden", filters.rank);

  function periodHref(period: number) {
    const next = new URLSearchParams(query);
    next.set("periodo", String(period));
    return PATH + "?" + next.toString();
  }

  const baseHref = periodHref(days);
  const requestedPage = Number(params.pagina);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  return (
    <>
      <HeaderBar breadcrumb="Agencia / Contenido" />
      <div className="mx-auto grid w-full max-w-[1500px] gap-6 px-4 py-7 sm:px-6 lg:px-8">
        <PageHeading
          title="Contenido"
          description="Compará formatos de Instagram, seguí las oportunidades y organizá las próximas piezas."
          action={
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="#planificacion" className="min-h-11">Ir al tablero</ButtonLink>
              <ButtonLink href={PLANNER} className="min-h-11"><CalendarDays size={16} aria-hidden /> Planificador</ButtonLink>
            </div>
          }
        />
        <section className="grid min-w-0 gap-4" aria-labelledby="content-performance-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="content-performance-heading" className="text-lg font-semibold text-lm-ink">Rendimiento de Instagram</h2>
            <Tabs aria-label="Período de contenido">
              {([7, 30, 90] as const).map((period) => (
                <TabLink key={period} href={periodHref(period)} active={period === days} scroll={false} className="min-h-10">
                  {period} días
                </TabLink>
              ))}
            </Tabs>
          </div>
          <LiveFilterBar
            action={PATH}
            fixed={{ periodo: String(days) }}
            fields={[
              { name: "formato", label: "Formato", value: filters.kind ?? "", options: [
                { value: "", label: "Todos los formatos" },
                ...contentKinds.map((kind) => ({ value: kind, label: KIND_LABEL[kind] })),
              ] },
              { name: "cara", label: "Cara en video", value: filters.face ?? "", options: [
                { value: "", label: "Cualquier presencia" },
                ...faceOptions.map((face) => ({ value: face, label: faceLabels[face] })),
              ] },
              { name: "etapa", label: "Etapa", value: filters.stage ?? "", options: [
                { value: "", label: "Todas las etapas" },
                ...editorialStages.map((stage) => ({ value: stage, label: editorialStageLabels[stage] })),
                { value: "unknown", label: "Sin etapa" },
              ] },
              { name: "orden", label: "Orden del ranking", value: filters.rank, resetValue: "views",
                options: contentMetrics.map((key) => ({ value: key, label: contentMetricLabels[key] })) },
            ]}
          />
          <Suspense key={baseHref + page} fallback={<AgencyPanelLoading label="métricas de contenido" />}>
            <ContentPerformance window={window} filters={filters} page={page} baseHref={baseHref} />
          </Suspense>
          <Suspense key={baseHref} fallback={<AgencyPanelLoading label="atribución comercial" />}>
            <ContentCommercial window={window} filters={filters} />
          </Suspense>
        </section>
        <section id="planificacion" aria-labelledby="content-planning-heading" className="grid min-w-0 scroll-mt-4 gap-4">
          <h2 id="content-planning-heading" className="text-lg font-semibold text-lm-ink">Planificación de contenido</h2>
          <AgencyPanel title="Nueva idea">
            <NewEditorialIdea />
          </AgencyPanel>
          <Suspense fallback={<AgencyPanelLoading label="tablero editorial" />}>
            <EditorialBoard />
          </Suspense>
        </section>
      </div>
    </>
  );
}

async function EditorialBoard() {
  const { columns, scheduled, scheduledCount } = await getEditorialBoard();
  return (
    <div className="grid min-w-0 gap-4">
      <AgencyPanel title="Con fecha" href={PLANNER} linkLabel="Ver calendario">
        {scheduled.length ? (
          <ul className="divide-y divide-lm-line">
            {scheduled.map((item) => {
              const date = item.scheduled_for!;
              return (
                <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5">
                  <Link href={`${PLANNER}?date=${isoDateOf(date)}&pieza=${item.id}`} className="text-sm font-medium wrap-anywhere text-lm-ink hover:text-lm-signal-text focus-visible:lm-focus">{item.title}</Link>
                  <time dateTime={date} className="text-xs text-lm-ink-2">{formatDate.format(new Date(date))} · {timeOfDay(date)}</time>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-lm-ink-2">Todavía no hay piezas con fecha.</p>}
        {scheduledCount > scheduled.length ? <p className="mt-2 text-xs text-lm-ink-2">Mostrando {editorialLimit} de {scheduledCount}. El resto está en el calendario.</p> : null}
      </AgencyPanel>
      <section className="grid min-w-0 gap-3" aria-labelledby="editorial-title-heading">
        <h2 id="editorial-title-heading" className="text-lg font-semibold text-lm-ink">Tablero editorial</h2>
        <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
          {columns.map(({ status, items, count }) => (
            <section key={status} className="min-w-0 rounded-lm-lg border border-lm-line bg-lm-surface/70 p-3">
              <h3 className="flex items-center justify-between gap-2 px-1 text-sm font-semibold text-lm-ink">
                {STATUS_LABEL[status]} <span className="text-xs font-medium tabular-nums text-lm-ink-2">{count}</span>
              </h3>
              {items.length ? (
                <ul className="mt-3 grid gap-2">
                  {items.map((item) => (
                    <li key={item.id} className="lm-spotlight rounded-lm-md border border-lm-line bg-lm-ink/3 p-2.5 focus-within:border-lm-signal/45">
                      <Spotlight />
                      <Link href={`${PLANNER}?pieza=${item.id}`} prefetch={false} className="text-sm font-medium wrap-anywhere text-lm-ink hover:text-lm-signal-text focus-visible:lm-focus">{item.title}</Link>
                      <p className="mt-1 text-xs text-lm-ink-2">{KIND_LABEL[item.kind]}{item.objective ? ` · ${OBJECTIVE_LABEL[item.objective]}` : ""}</p>
                      <EditorialStageControl id={item.id} status={item.status} title={item.title} />
                    </li>
                  ))}
                </ul>
              ) : <p className="px-1 pt-3 pb-1 text-xs text-lm-ink-2">Sin piezas en esta etapa.</p>}
              {count > items.length ? <Link href={PLANNER} className="mt-3 inline-flex text-xs text-lm-signal-text hover:underline focus-visible:lm-focus">Ver todas en el planificador</Link> : null}
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}
