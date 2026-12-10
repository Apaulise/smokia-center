import { ArrowRight, CalendarDays, FolderKanban, ListChecks } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { AgencyPanel, AgencyPanelLoading } from "@/components/agency/panel";
import { AgencyToday } from "@/components/agency/today";
import { ButtonLink } from "@/components/ui/button";
import { Kpi, KpiRow } from "@/components/ui/kpi-row";
import { MetricBars } from "@/components/ui/metric-bars";
import { metricColors } from "@/components/ui/metric-colors";
import { HeaderBar } from "@/components/ui/page-header";
import { Spotlight } from "@/components/ui/spotlight";
import { AgencySubmenu } from "@/components/agency/navigation";
import { getAgencyContentMetrics } from "@/lib/agency/content";
import { getAgencyDelivery } from "@/lib/agency/overview";
import { summarizeFinanceMonth } from "@/lib/billing/finance";
import { billingToday, formatBillingAmount, getBillingAmounts } from "@/lib/billing/model";
import { listBillingEntries, listBillingExpenses } from "@/lib/billing/queries";
import { projectStatusLabels } from "@/lib/crm/projects/model";
import { callDashboardMetrics, callDashboardWindow } from "@/lib/leads/appointments/dashboard";
import { BUSINESS_TIME_ZONE } from "@/lib/leads/calendar";
import { getLeadsFunnel, listAppointmentsInRange, listUpcomingAppointments } from "@/lib/leads/queries";
import { STAGE_GROUP, STAGE_GROUPS } from "@/lib/leads/status";

export const metadata = { title: "Hoy · Agencia" };

const number = new Intl.NumberFormat("es-AR");
const date = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: BUSINESS_TIME_ZONE });
const dateNoTime = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: BUSINESS_TIME_ZONE });
const weekLabel = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function AgencyPage({ searchParams }: { searchParams: Promise<{ vista?: string }> }) {
  const metrics = (await searchParams).vista === "metricas";
  const pendingHref = "/leads/agencia";
  const metricsHref = "/leads/agencia?vista=metricas";
  return (
    <>
      <AgencySubmenu section="Hoy" activeHref={metrics ? metricsHref : pendingHref}
        links={[{ label: "Pendientes", href: pendingHref }, { label: "Métricas", href: metricsHref }]} />
      <HeaderBar breadcrumb="Agencia" />
      <div className="mx-auto grid w-full max-w-[1500px] gap-5 px-4 py-7 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight text-lm-ink sm:text-4xl">Hoy</h1>
            <p className="mt-1 text-sm text-lm-ink-2">{dateNoTime.format(new Date())}</p>
          </div>
          <ButtonLink href="/leads/chats?f=por_responder" variant="primary" className="min-h-11">Ver DMs <ArrowRight size={16} aria-hidden /></ButtonLink>
        </header>
        {metrics ? (
          <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <Suspense fallback={<AgencyPanelLoading label="embudo comercial" />}><PipelineOverview /></Suspense>
            <Suspense fallback={<AgencyPanelLoading label="llamadas" />}><CallsOverview /></Suspense>
            <Suspense fallback={<AgencyPanelLoading label="proyectos" />}><DeliveryOverview /></Suspense>
            <Suspense fallback={<AgencyPanelLoading label="finanzas" />}><FinanceOverview /></Suspense>
            <Suspense fallback={<AgencyPanelLoading label="contenido" />}><ContentOverview /></Suspense>
          </div>
        ) : <AgencyToday />}
      </div>
    </>
  );
}

async function PipelineOverview() {
  const funnel = await getLeadsFunnel();
  const counts = new Map(funnel.map(({ status, lead_count }) => [status, lead_count]));
  const stages = STAGE_GROUPS.map((label) => ({ label, count: STAGE_GROUP[label].reduce((sum, status) => sum + (counts.get(status) ?? 0), 0) }));
  const total = stages.reduce((sum, stage) => sum + stage.count, 0);
  return (
    <AgencyPanel title="Embudo comercial" href="/leads/embudo" linkLabel="Abrir CRM" spotlight={false}>
      <MetricBars label="Leads por etapa" series={[{ label: "Leads", color: metricColors.gold }]} groups={stages.map(({ label, count }) => ({
        label,
        shortLabel: label === "En conversación" ? "Conversación" : label,
        values: [count],
        sample: { label, readings: [
          { label: "Leads", value: number.format(count) },
          { label: "Del total", value: total ? `${number.format(count * 100 / total)}%` : "—" },
        ] },
      }))} />
      <p className="mt-4 text-xs text-lm-ink-2">{number.format(counts.get("CERRADO_GANADO") ?? 0)} ganados · {number.format(counts.get("CERRADO_PERDIDO") ?? 0)} perdidos</p>
    </AgencyPanel>
  );
}

async function CallsOverview() {
  const now = new Date();
  const range = callDashboardWindow(now);
  const [upcoming, rows] = await Promise.all([listUpcomingAppointments(4), listAppointmentsInRange(range.from, range.to)]);
  const metrics = callDashboardMetrics(rows, now);
  return (
    <AgencyPanel title="Mis llamadas" href="/leads/agenda" linkLabel="Abrir agenda" spotlight={false}>
      <div className="mb-4">
        <MetricBars label="Mis llamadas por semana" series={[{ label: "En agenda", color: metricColors.gold }]} compact groups={metrics.weeks.map((week) => {
          const label = weekLabel.format(new Date(week.date));
          return { label, values: [week.scheduled], sample: { label: `Semana del ${label}`, readings: [
            { label: "En agenda", value: number.format(week.scheduled) },
            { label: "Realizadas", value: number.format(week.held) },
            { label: "No asistieron", value: number.format(week.missed) },
          ] } };
        })} />
      </div>
      {upcoming.length ? (
        <ul className="divide-y divide-lm-line border-t border-lm-line">
          {upcoming.map((call) => (
            <li key={call.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-sm">
              <Link className="inline-flex min-w-0 items-center gap-2 text-lm-ink hover:text-lm-signal-text focus-visible:lm-focus" href={call.leads ? `/leads/${call.leads.id}` : "/leads/agenda"}>
                <CalendarDays size={14} className="shrink-0 text-lm-ink-2" aria-hidden /> <span className="wrap-anywhere">{call.leads?.name ?? call.title}</span>
              </Link>
              <time dateTime={call.starts_at} className="text-xs text-lm-ink-2">{date.format(new Date(call.starts_at))}</time>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-lm-ink-2">No tenés llamadas próximas.</p>}
    </AgencyPanel>
  );
}

async function DeliveryOverview() {
  const delivery = await getAgencyDelivery();
  return (
    <AgencyPanel title="Entregas del equipo" href="/leads/proyectos" linkLabel="Ver proyectos">
      {delivery.ready ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[
              { label: "Clientes activos", value: delivery.clients, href: "/leads/clientes" },
              { label: "Proyectos abiertos", value: delivery.projects, href: "/leads/proyectos" },
              { label: "Tareas pendientes", value: delivery.tasks, href: "/leads/seguimiento/tareas", icon: ListChecks },
            ].map(({ href, label, value, icon: Icon }) => (
              <Link key={href} href={href} className="lm-spotlight lm-pressable grid min-w-0 gap-1 rounded-lm-md border border-lm-line px-3 py-2.5 text-lm-ink hover:border-lm-signal/45 focus-visible:lm-focus">
                <Spotlight />
                <span className="flex items-center gap-1.5 font-mono text-xl font-medium">{value}{Icon ? <Icon size={14} aria-hidden className="text-lm-signal-text" /> : null}</span>
                <span className="text-xs text-lm-ink-2">{label}</span>
              </Link>
            ))}
          </div>
          {delivery.activeProjects.length ? (
            <ul className="mt-3 divide-y divide-lm-line">
              {delivery.activeProjects.map((project) => (
                <li key={project.id}>
                  <Link href={`/leads/proyectos/${project.id}`} prefetch={false} className="flex min-h-11 items-center gap-2 py-2 text-sm hover:text-lm-signal-text focus-visible:lm-focus">
                    <FolderKanban size={14} className="shrink-0 text-lm-ink-2" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{project.name}</span>
                    <span className="max-w-[40%] text-right text-xs text-lm-ink-2">{projectStatusLabels[project.status]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : <p className="text-sm text-lm-ink-2">Los datos de entrega requieren la migración del CRM.</p>}
    </AgencyPanel>
  );
}

async function FinanceOverview() {
  const [{ ready, entries }, expenseData] = await Promise.all([listBillingEntries(), listBillingExpenses()]);
  const today = billingToday();
  const showExpenses = expenseData.ready && expenseData.canManage;
  const active = entries.filter((entry) => !entry.voided);
  const currencies = [...new Set([...active, ...expenseData.expenses.filter((expense) => !expense.voided)].map((item) => item.currency))].sort();
  return (
    <AgencyPanel title="Finanzas del mes" href="/facturacion" linkLabel="Abrir Finanzas">
      {!ready ? <p className="text-sm text-lm-ink-2">Los datos financieros requieren la migración del CRM.</p> : currencies.length ? (
        <ul className="grid gap-2">
          {currencies.map((currency) => {
            const totals = summarizeFinanceMonth(active, expenseData.expenses, today.slice(0, 7), currency);
            const pending = active.filter((entry) => entry.currency === currency)
              .reduce((sum, entry) => sum + getBillingAmounts(entry, today).outstanding, 0);
            return (
              <li key={currency} className="rounded-lm-md border border-lm-line p-3">
                <dl className="grid grid-cols-2 gap-2 text-xs text-lm-ink-2">
                  {[
                    { label: "Cobrado este mes", value: totals.collected },
                    ...(showExpenses ? [{ label: "Gastado este mes", value: totals.spent }, { label: "Neto del mes", value: totals.net }] : []),
                    { label: "Total por cobrar", value: pending },
                  ].map(({ label, value }) => (
                    <div key={label} className="grid min-w-0 gap-1">
                      <dt>{label}</dt>
                      <dd className="font-mono text-sm wrap-anywhere text-lm-ink">{formatBillingAmount(value, currency)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            );
          })}
        </ul>
      ) : <p className="text-sm text-lm-ink-2">Todavía no hay movimientos para mostrar.</p>}
    </AgencyPanel>
  );
}

async function ContentOverview() {
  const metrics = await getAgencyContentMetrics(30);
  return (
    <AgencyPanel title="Instagram · 30 días" href="/leads/agencia/contenido" linkLabel="Ver contenido" className="xl:col-span-2">
      {metrics.account ? (
        <KpiRow>
          <Kpi label="Piezas analizadas" value={number.format(metrics.posts)} />
          <Kpi label="Vistas de esas piezas" value={metrics.totalViews === null ? "—" : number.format(metrics.totalViews)} signal />
          <Kpi label="Interacciones" value={metrics.dailyInteractionsSum === null ? "—" : number.format(metrics.dailyInteractionsSum)} />
          <Kpi label="Variación de seguidores" value={metrics.followersChange === null ? "—" : number.format(metrics.followersChange)} />
        </KpiRow>
      ) : <p className="text-sm text-lm-ink-2">Vas a ver métricas cuando conectes Instagram en Marca personal.</p>}
    </AgencyPanel>
  );
}
