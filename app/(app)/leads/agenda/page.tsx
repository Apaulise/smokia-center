import { Suspense } from "react";

import { AgendaView } from "@/components/leads/agenda/agenda-view";
import { AgendaScopeToggle, type AgendaScope } from "@/components/leads/agenda/agenda-scope-toggle";
import { CallsMetrics } from "@/components/leads/agenda/calls-metrics";
import { NextAppointmentPanel } from "@/components/leads/agenda/next-appointment-panel";
import { PeriodNav, ViewToggle, type CalendarView } from "@/components/shell/calendar-nav";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";
import { TabLink, Tabs } from "@/components/ui/tabs";
import { listBillingClients } from "@/lib/billing/queries";
import { CALL_TYPES, CALL_TYPE_LABEL, isCallType } from "@/lib/leads/appointments";
import { callDashboardMetrics, callDashboardWindow, isOpenCall, isUpcomingCall, matchesCallType, type CallTypeFilter } from "@/lib/leads/appointments/dashboard";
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
import {
  getNextAppointmentBriefing,
  listAppointmentsInRange,
  listLeadsLite,
  listUpcomingAppointmentsList,
} from "@/lib/leads/queries";
import { getTeamDirectory, isTeamAgendaAvailable, listTeamAppointmentsInRange, listTeamUpcomingAppointments } from "@/lib/leads/team/queries";
import { getCurrentUser } from "@/lib/supabase/server";

export const metadata = { title: "Llamadas y agenda" };

const PATH = "/leads/agenda";
const LIMIT = 1000;
const TYPE_OPTIONS: { value: CallTypeFilter; label: string }[] = [
  { value: "all", label: "Todas" },
  ...CALL_TYPES.map((type) => ({ value: type, label: CALL_TYPE_LABEL[type] })),
  { value: "untyped", label: "Sin tipo" },
];

type SearchParams = { view?: string; date?: string; scope?: string; type?: string; list?: string; nuevo?: string };
type CallList = "proximas" | "historial";

function callsHref(scope: AgendaScope, filter: CallTypeFilter = "all", list: CallList = "proximas") {
  const params = new URLSearchParams();
  if (scope === "team") params.set("scope", scope);
  if (filter !== "all") params.set("type", filter);
  if (list !== "proximas") params.set("list", list);
  return params.size ? `${PATH}?${params}` : PATH;
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().startsWith(value);
}

export default async function AgendaPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [params, user] = await Promise.all([searchParams, getCurrentUser()]);
  if (!user) return null;

  const view = params.view === "semana" || params.view === "lista" || params.view === "mes" ? params.view : "resumen";
  const filter: CallTypeFilter = params.type === "untyped" || isCallType(params.type) ? params.type : "all";
  const list: CallList = params.list === "historial" ? "historial" : "proximas";
  const now = new Date();
  const today = todayIso(now);
  const anchor = validDate(params.date) ? params.date : today;
  const monthStart = startOfMonthIso(anchor);
  const weekStart = startOfWeekIso(anchor);
  const days = view === "mes" ? monthGridDays(monthStart) : view === "semana" ? weekDays(weekStart) : [];
  const requestedTeam = params.scope === "team";

  const range = view === "resumen" ? callDashboardWindow(now) : view === "lista" ? null : {
    from: isoDateToUtcInstant(days[0]), to: isoDateToUtcInstant(addDaysIso(days[days.length - 1], 1)),
  };
  async function appointmentsFor(team: boolean) {
    const readRange = team ? listTeamAppointmentsInRange : listAppointmentsInRange;
    const readOpen = team ? listTeamUpcomingAppointments : listUpcomingAppointmentsList;
    return Promise.all([range ? readRange(range.from, range.to) : [],
      view === "resumen" ? readOpen(LIMIT) : view === "lista" ? readOpen() : []]);
  }
  const [leads, clients, members, teamAvailable, mine] = await Promise.all([
    listLeadsLite(),
    listBillingClients(),
    getTeamDirectory(),
    isTeamAgendaAvailable(),
    requestedTeam ? null : appointmentsFor(false),
  ]);
  const hasTeam = members.length > 1;
  const scope: AgendaScope = requestedTeam && hasTeam && teamAvailable ? "team" : "mine";
  const [recent, open] = mine ?? await appointmentsFor(scope === "team");
  const scopeToggle = <AgendaScopeToggle scope={scope} view={view} date={anchor} hasTeam={hasTeam} teamAvailable={teamAvailable} type={filter} list={list} />;
  const shared = { leads, clients, today, scope, members, currentUserId: user.id, initialCreate: params.nuevo === "1" };
  const extraParams = { scope: scope === "team" ? "team" : undefined };
  const calendarHref = (mode: CalendarView) => `${PATH}?${new URLSearchParams({ view: mode, date: anchor, ...(scope === "team" ? { scope } : {}) })}`;

  if (view === "resumen") {
    const filtered = recent.filter((call) => matchesCallType(call, filter));
    const queue = open.filter((call) => isOpenCall(call) && matchesCallType(call, filter));
    const history = filtered.filter((call) => !isOpenCall(call) && new Date(call.starts_at) <= now).reverse();
    const meetings = list === "historial" ? history : queue;
    return (
      <>
        <HeaderBar breadcrumb="Agencia / Llamadas" />
        <div className="mx-auto w-full max-w-[1500px] px-4 py-7 sm:px-6 lg:px-8">
          <AgendaView
            {...shared}
            view="lista"
            days={[]}
            appointments={meetings}
            dashboard={{
              filters: (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Tabs aria-label="Tipo de llamada" className="w-auto flex-wrap rounded-lm-lg">
                    {TYPE_OPTIONS.map(({ value, label }) => <TabLink key={value} href={callsHref(scope, value, list)} active={value === filter} className="min-h-10" scroll={false}>{label}</TabLink>)}
                  </Tabs>
                  {scopeToggle}
                </div>
              ),
              metrics: <CallsMetrics metrics={callDashboardMetrics(filtered, now)} upcoming={queue.filter((call) => isUpcomingCall(call, now)).length} filter={filter} truncated={recent.length >= LIMIT || open.length >= LIMIT} />,
              controls: (
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h2 id="agenda-de-llamadas" className="text-lg font-semibold text-lm-ink">Agenda de llamadas</h2>
                    <p className="mt-1 text-xs text-lm-ink-2">{list === "historial" ? "Llamadas cerradas en las últimas 4 semanas." : "Llamadas próximas y pendientes de registrar su asistencia."}</p>
                  </div>
                  <Tabs aria-label="Vista de llamadas" className="w-auto flex-wrap rounded-lm-lg">
                    <TabLink href={callsHref(scope, filter)} active={list === "proximas"} className="min-h-10" scroll={false}>Pendientes</TabLink>
                    <TabLink href={callsHref(scope, filter, "historial")} active={list === "historial"} className="min-h-10" scroll={false}>Historial</TabLink>
                    <TabLink href={calendarHref("mes")} className="min-h-10">Calendario</TabLink>
                  </Tabs>
                </div>
              ),
              emptyTitle: list === "historial" ? "Sin llamadas en el historial" : "Sin llamadas pendientes",
              emptyDescription: list === "historial" ? "Los resultados que registres aparecen acá." : "Agendá una llamada o cambiá de filtro.",
              defaultCallType: isCallType(filter) ? filter : undefined,
            }}
          />
        </div>
      </>
    );
  }

  const appointments = view === "lista" ? open : recent;

  return (
    <>
      <HeaderBar breadcrumb="Agencia / Llamadas / Calendario" />
      <div className="flex min-w-0 flex-col xl:flex-row">
        <div className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <PageHeading
            title={view === "lista" ? "Agenda" : view === "semana" ? weekLabel(days) : monthLabel(monthStart)}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <TabLink href={callsHref(scope)} className="min-h-10">Resumen de llamadas</TabLink>
                {scopeToggle}
                {view !== "lista" ? (
                  <PeriodNav basePath={PATH} view={view}
                    prev={view === "semana" ? addDaysIso(weekStart, -7) : addMonthsIso(monthStart, -1)}
                    next={view === "semana" ? addDaysIso(weekStart, 7) : addMonthsIso(monthStart, 1)}
                    today={today} extraParams={extraParams} />
                ) : null}
                <ViewToggle basePath={PATH} view={view} date={anchor} extraParams={extraParams} />
              </div>
            }
          />
          <div className="mt-6">
            <AgendaView {...shared} view={view} days={days} currentMonth={view === "mes" ? monthStart.slice(0, 7) : undefined} appointments={appointments} />
          </div>
        </div>
        {scope === "mine" ? <Suspense fallback={null}><UpcomingBriefing /></Suspense> : null}
      </div>
    </>
  );
}

async function UpcomingBriefing() {
  return <NextAppointmentPanel briefing={await getNextAppointmentBriefing()} />;
}
