import { CalendarClock, CalendarCheck2, CircleCheck, UserRoundX } from "lucide-react";
import type { ReactNode } from "react";

import { MetricBars } from "@/components/ui/metric-bars";
import { metricColors } from "@/components/ui/metric-colors";
import { Spotlight } from "@/components/ui/spotlight";
import { CALL_OUTCOME_LABEL, CALL_TYPE_LABEL } from "@/lib/leads/appointments";
import type { CallDashboardMetrics, CallTypeFilter } from "@/lib/leads/appointments/dashboard";

const panel = "lm-spotlight lm-glass-soft min-w-0 rounded-lm-lg border border-lm-line p-4 sm:p-5";
const heading = "text-sm font-semibold text-lm-ink";
const weeklySeries = [
  { label: "En agenda", color: metricColors.gold },
  { label: "Realizadas", color: metricColors.green },
  { label: "No asistieron", color: metricColors.red },
];
const attendanceSeries = weeklySeries.slice(1);
const outcomeSeries = [{ label: "Llamadas", color: metricColors.gold }];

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
            <Spotlight />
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
          <Spotlight />
          <h2 className={heading}>Llamadas por semana</h2>
          <p className="mt-1 text-xs text-lm-ink-3">Por fecha de reunión, desde el lunes.</p>
          <div className="mt-4">
            <MetricBars label="Llamadas por semana" series={weeklySeries} compact groups={metrics.weeks.map((week) => {
              const label = date.format(new Date(week.date));
              const values = [week.scheduled, week.held, week.missed];
              return { label, values, sample: { label: `Semana del ${label}`, readings: weeklySeries.map((series, i) => ({ ...series, value: String(values[i]) })) } };
            })} />
          </div>
        </div>

        <div className={panel}>
          <Spotlight />
          <h2 className={heading}>Asistencia por tipo</h2>
          <p className="mt-1 text-xs text-lm-ink-3">Últimas 4 semanas.</p>
          {attendance.length && attendance.some(({ held, missed }) => held + missed > 0) ? (
            <div className="mt-4">
              <MetricBars label="Asistencia por tipo" series={attendanceSeries} compact groups={attendance.map(({ type, held, missed }) => {
                const label = type === "untyped" ? "Sin tipo" : CALL_TYPE_LABEL[type];
                return { label, values: [held, missed], sample: { label, readings: [
                  { ...attendanceSeries[0], value: String(held) },
                  { ...attendanceSeries[1], value: String(missed) },
                  { label: "Asistencia", value: held + missed ? `${Math.round(held * 100 / (held + missed))}%` : "Sin datos" },
                ] } };
              })} />
            </div>
          ) : <ChartEmpty>Todavía no hay asistencia registrada.</ChartEmpty>}
        </div>

        <div className={panel}>
          <Spotlight />
          <h2 className={heading}>Resultado comercial</h2>
          <p className="mt-1 text-xs text-lm-ink-3">Llamadas realizadas en las últimas 4 semanas.</p>
          {totalOutcomes ? (
            <div className="mt-4">
              <MetricBars label="Resultado comercial" series={outcomeSeries} compact groups={metrics.outcomes.map(({ outcome, count }) => {
                const label = CALL_OUTCOME_LABEL[outcome];
                return { label, values: [count], sample: { label, readings: [
                  { ...outcomeSeries[0], value: String(count) },
                  { label: "Del total con resultado", value: `${Math.round(count * 100 / totalOutcomes)}%` },
                ] } };
              })} />
            </div>
          ) : <ChartEmpty>Todavía no hay resultados registrados.</ChartEmpty>}
          {metrics.unrecordedOutcomes ? (
            <p className="mt-3 text-xs text-lm-ink-3">{metrics.unrecordedOutcomes} sin resultado cargado.</p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function ChartEmpty({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-xs text-lm-ink-2">{children}</p>;
}
