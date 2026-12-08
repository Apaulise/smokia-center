import { CalendarDays, ExternalLink } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { EditorialStageControl, NewEditorialIdea } from "@/components/agency/editorial-controls";
import { AgencyPanel, AgencyPanelLoading } from "@/components/agency/panel";
import { BrandLineChart } from "@/components/brand/dashboard/line-chart";
import { ContentAttribution } from "@/components/leads/execution/content-attribution";
import { ButtonLink } from "@/components/ui/button";
import { Kpi, KpiRow } from "@/components/ui/kpi-row";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";
import { Spotlight } from "@/components/ui/spotlight";
import { TabLink, Tabs } from "@/components/ui/tabs";
import { editorialLimit, getAgencyContentMetrics, getEditorialBoard } from "@/lib/agency/content";
import { KIND_LABEL, OBJECTIVE_LABEL, STATUS_LABEL } from "@/lib/brand/planner/schema";
import { isoDateOf, timeOfDay } from "@/lib/leads/calendar";

export const metadata = { title: "Contenido de la agencia" };

const PATH = "/leads/agencia/contenido";
const PLANNER = "/marca/planificador";
const number = new Intl.NumberFormat("es-AR");
const show = (value: number | null) => value === null ? "—" : number.format(value);
const formatDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeZone: "America/Argentina/Buenos_Aires" });

export default async function AgencyContentPage({ searchParams }: { searchParams: Promise<{ periodo?: string | string[] }> }) {
  const { periodo } = await searchParams;
  const days = periodo === "7" ? 7 : periodo === "90" ? 90 : 30;
  return (
    <>
      <HeaderBar breadcrumb="Agencia / Contenido" />
      <div className="mx-auto grid w-full max-w-[1500px] gap-6 px-4 py-7 sm:px-6 lg:px-8">
        <PageHeading
          title="Contenido"
          description="Organizá las ideas de Instagram y medí el rendimiento de lo publicado."
          action={<ButtonLink href={PLANNER} className="min-h-11"><CalendarDays size={16} aria-hidden /> Planificador</ButtonLink>}
        />
        <AgencyPanel title="Nueva idea">
          <NewEditorialIdea />
        </AgencyPanel>
        <Suspense fallback={<AgencyPanelLoading label="tablero editorial" />}>
          <EditorialBoard />
        </Suspense>
        <div className="grid min-w-0 gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-lm-ink">Rendimiento</h2>
            <Tabs aria-label="Período de contenido">
              {([7, 30, 90] as const).map((period) => (
                <TabLink key={period} href={`${PATH}?periodo=${period}`} active={period === days} scroll={false} className="min-h-10">
                  {period} días
                </TabLink>
              ))}
            </Tabs>
          </div>
          <Suspense key={days} fallback={<AgencyPanelLoading label="métricas de contenido" />}>
            <ContentPerformance days={days} />
          </Suspense>
          <Suspense key={`attribution-${days}`} fallback={<AgencyPanelLoading label="atribución comercial" />}>
            <ContentAttribution days={days} />
          </Suspense>
        </div>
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

const reachSeries = [{ key: "reach", label: "Alcance diario", color: "var(--color-lm-signal-text)", area: true }];
const interactionSeries = [{ key: "total_interactions", label: "Interacciones", color: "var(--color-lm-success)", area: true }];

async function ContentPerformance({ days }: { days: 7 | 30 | 90 }) {
  const metrics = await getAgencyContentMetrics(days);
  if (!metrics.account) return (
    <AgencyPanel title="Métricas de Instagram" href="/configuracion" linkLabel="Configuración">
      <p className="text-sm text-lm-ink-2">Conectá la cuenta de Instagram para ver sus métricas acá.</p>
    </AgencyPanel>
  );
  const followers = metrics.followersChange;
  return (
    <div className="grid min-w-0 gap-4">
      <KpiRow>
        <Kpi label="Vistas de piezas del período" value={show(metrics.totalViews)} signal mark />
        <Kpi label="Alcance diario acumulado" value={show(metrics.dailyReachSum)} delta="Puede incluir a la misma cuenta en varios días" />
        <Kpi label="Interacciones del período" value={show(metrics.dailyInteractionsSum)} />
        <Kpi label="Variación de seguidores" value={followers != null && followers > 0 ? `+${show(followers)}` : show(followers)} />
        <Kpi label="Publicaciones analizadas" value={metrics.posts} delta={metrics.capped ? "Hasta 500 recientes" : undefined} />
      </KpiRow>
      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <AgencyPanel title="Alcance por día"><BrandLineChart points={metrics.timeline} series={reachSeries} /></AgencyPanel>
        <AgencyPanel title="Interacciones por día"><BrandLineChart points={metrics.timeline} series={interactionSeries} /></AgencyPanel>
      </div>
      <AgencyPanel title="Publicaciones con más vistas" href="/marca/contenido" linkLabel="Biblioteca">
        {metrics.ranking.length ? (
          <ol className="divide-y divide-lm-line">
            {metrics.ranking.map((post, index) => (
              <li key={post.post_id}>
                <Link href={`/marca/contenido/${post.post_id}`} prefetch={false} className="flex min-h-11 items-center gap-3 rounded-lm-sm py-2 text-sm focus-visible:lm-focus hover:text-lm-signal-text">
                  <span className="font-mono text-xs text-lm-ink-2">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{post.caption || KIND_LABEL[post.kind]}</span>
                  <span className="shrink-0 text-xs tabular-nums text-lm-ink-2">{show(post.views)} vistas</span>
                  <ExternalLink size={14} className="shrink-0" aria-hidden />
                </Link>
              </li>
            ))}
          </ol>
        ) : <p className="text-sm text-lm-ink-2">Todavía no hay publicaciones con vistas para este período.</p>}
      </AgencyPanel>
    </div>
  );
}
