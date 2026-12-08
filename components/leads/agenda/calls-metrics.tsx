import { CalendarClock, CalendarCheck2, CircleCheck, UserRoundX } from "lucide-react";
import type { ReactNode } from "react";

import { CALL_OUTCOME_LABEL, CALL_TYPE_LABEL } from "@/lib/leads/appointments";
import type { CallDashboardMetrics, CallTypeFilter } from "@/lib/leads/appointments/dashboard";

const panel = "lm-glass-soft min-w-0 rounded-lm-lg border border-lm-line p-4 sm:p-5";
const heading = "text-sm font-semibold text-lm-ink";

export function CallsMetrics({
  metrics,
  upcoming,
  filter,
  truncated,
}: {
  metrics: CallDashboardMetrics;
  upcoming: number;
  filter: CallTypeFilter;
  truncated: boolean;
}) {
  const date = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", timeZone: "UTC" });
  const maxWeekly = Math.max(1, ...metrics.weeks.map(({ scheduled }) => scheduled));
  const attendance = metrics.attendance.filter((group) => filter === "all" ? group.held + group.missed > 0 : group.type === filter);
  const stats = [
    { label: "Próximas llamadas", value: upcoming, hint: "Agendadas y confirmadas", icon: CalendarClock, tone: "text-lm-signal-text" },
    { label: "Realizadas", value: metrics.held, hint: "Últimas 4 semanas", icon: CalendarCheck2, tone: "text-lm-success" },
    { label: "No asistieron", value: metrics.missed, hint: "Últimas 4 semanas", icon: UserRoundX, tone: "text-lm-danger" },
    { label: "Asistencia", value: metrics.attendanceRate === null ? "—" : `${metrics.attendanceRate}%`, hint: "Sobre las llamadas con asistencia registrada", icon: CircleCheck, tone: "text-lm-info" },
  ];
  const totalOutcomes = metrics.outcomes.reduce((sum, { count }) => sum + count, 0);

  return (
    <section aria-label="Métricas de llamadas" className="grid min-w-0 gap-3">
      {truncated ? <p className="text-xs text-lm-ink-2">Se alcanzó el límite de registros. Los totales pueden ser parciales.</p> : null}
      <dl className="grid min-w-0 grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map(({ label, value, hint, icon: Icon, tone }) => (
          <div key={label} className={panel}>
            <dt className="flex min-w-0 items-start gap-2 text-xs font-medium text-lm-ink-2 sm:items-center">
              <Icon aria-hidden className={`size-4 shrink-0 ${tone}`} strokeWidth={1.6} />
              {label}
            </dt>
            <dd className="mt-2 text-2xl font-medium tracking-tight tabular-nums text-lm-ink">{value}</dd>
            <dd className="mt-1 text-xs text-lm-ink-3">{hint}</dd>
          </div>
        ))}
      </dl>

      <div className="grid min-w-0 gap-3 lg:grid-cols-3">
        <div className={panel}>
          <h2 className={heading}>Llamadas por semana</h2>
          <p className="mt-1 text-xs text-lm-ink-3">Por fecha de reunión, desde el lunes.</p>
          <ul className="mt-4 grid gap-2.5">
            {metrics.weeks.map((week) => (
              <li key={week.date} className="grid grid-cols-[4.5rem_minmax(0,1fr)_2rem] items-center gap-2 text-xs">
                <time dateTime={week.date} className="whitespace-nowrap text-lm-ink-2">{date.format(new Date(week.date))}</time>
                <ChartBar value={week.scheduled} total={maxWeekly} color="bg-lm-signal" />
                <span className="text-right tabular-nums text-lm-ink">{week.scheduled}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className={panel}>
          <h2 className={heading}>Asistencia por tipo</h2>
          <p className="mt-1 text-xs text-lm-ink-3">Últimas 4 semanas.</p>
          {attendance.length && attendance.some(({ held, missed }) => held + missed > 0) ? (
            <ul className="mt-4 grid gap-2.5">
              {attendance.map(({ type, held, missed }) => (
                <li key={type} className="grid gap-1.5 text-xs">
                  <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
                    <span className="font-medium text-lm-ink">{type === "untyped" ? "Sin tipo" : CALL_TYPE_LABEL[type]}</span>
                    <span className="text-lm-ink-2 tabular-nums">{held} realizadas · {missed} no asistieron</span>
                  </div>
                  <ChartBar value={held} total={held + missed} color="bg-lm-success" remainder="bg-lm-danger/45" />
                </li>
              ))}
            </ul>
          ) : <ChartEmpty>Todavía no hay asistencia registrada.</ChartEmpty>}
        </div>

        <div className={panel}>
          <h2 className={heading}>Resultado comercial</h2>
          <p className="mt-1 text-xs text-lm-ink-3">Llamadas realizadas en las últimas 4 semanas.</p>
          {totalOutcomes ? (
            <ul className="mt-4 grid gap-2.5">
              {metrics.outcomes.map(({ outcome, count }) => (
                <li key={outcome} className="grid grid-cols-[5.5rem_minmax(0,1fr)_2rem] items-center gap-2 text-xs">
                  <span className="text-lm-ink-2">{CALL_OUTCOME_LABEL[outcome]}</span>
                  <ChartBar value={count} total={totalOutcomes} color={outcome === "won" ? "bg-lm-success" : outcome === "lost" ? "bg-lm-danger/70" : "bg-lm-signal"} />
                  <span className="text-right tabular-nums text-lm-ink">{count}</span>
                </li>
              ))}
            </ul>
          ) : <ChartEmpty>Todavía no hay resultados registrados.</ChartEmpty>}
          {metrics.unrecordedOutcomes ? (
            <p className="mt-3 text-xs text-lm-ink-3">{metrics.unrecordedOutcomes} sin resultado cargado.</p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function ChartBar({ value, total, color, remainder = "bg-lm-ink/8" }: { value: number; total: number; color: string; remainder?: string }) {
  return (
    <div aria-hidden className={`h-1.5 overflow-hidden rounded-full ${remainder}`}>
      <div className={`h-full rounded-full ${color}`} style={{ width: `${total > 0 ? 100 * value / total : 0}%` }} />
    </div>
  );
}

function ChartEmpty({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-xs text-lm-ink-2">{children}</p>;
}
