import {
  CALL_OUTCOMES,
  CALL_TYPES,
  isCallOutcome,
  isCallType,
  type AppointmentStatus,
  type CallType,
} from "@/lib/leads/appointments";
import { addDaysIso, isoDateOf, isoDateToUtcInstant, startOfWeekIso, todayIso } from "@/lib/leads/calendar";

export type CallTypeFilter = "all" | "untyped" | CallType;

type CallRow = {
  starts_at: string;
  status: AppointmentStatus;
  call_type: string | null;
  call_outcome: string | null;
};

const WEEK_COUNT = 4;

export function callDashboardWindow(now: Date) {
  const currentWeek = startOfWeekIso(todayIso(now));
  const weeks = Array.from({ length: WEEK_COUNT }, (_, index) =>
    addDaysIso(currentWeek, (index + 1 - WEEK_COUNT) * 7),
  );
  return {
    weeks,
    from: isoDateToUtcInstant(weeks[0]),
    to: isoDateToUtcInstant(addDaysIso(currentWeek, 7)),
  };
}

export function matchesCallType(row: Pick<CallRow, "call_type">, filter: CallTypeFilter) {
  if (filter === "all") return true;
  if (filter === "untyped") return !isCallType(row.call_type);
  return row.call_type === filter;
}

export function isOpenCall(row: Pick<CallRow, "status">) {
  return row.status === "AGENDADA" || row.status === "CONFIRMADA";
}

export function isUpcomingCall(row: Pick<CallRow, "starts_at" | "status">, now: Date) {
  return isOpenCall(row) && new Date(row.starts_at) >= now;
}

export function callDashboardMetrics(rows: readonly CallRow[], now: Date) {
  const { weeks: dates } = callDashboardWindow(now);
  const weeks = dates.map((date) => ({ date, scheduled: 0, held: 0, missed: 0 }));
  const attendance = [...CALL_TYPES, "untyped" as const].map((type) => ({ type, held: 0, missed: 0 }));
  const outcomes = CALL_OUTCOMES.map((outcome) => ({ outcome, count: 0 }));
  let held = 0;
  let missed = 0;
  let unrecordedOutcomes = 0;

  for (const row of rows) {
    if (row.status === "CANCELADA") continue;
    const week = weeks.find(({ date }) => date === startOfWeekIso(isoDateOf(row.starts_at)));
    if (!week) continue;
    week.scheduled += 1;
    if (new Date(row.starts_at) > now) continue;
    const type = isCallType(row.call_type) ? row.call_type : "untyped";
    const bucket = attendance.find((group) => group.type === type)!;
    if (row.status === "REALIZADA") {
      held += 1;
      week.held += 1;
      bucket.held += 1;
      const outcome = isCallOutcome(row.call_outcome) && outcomes.find((group) => group.outcome === row.call_outcome);
      if (outcome) outcome.count += 1;
      else unrecordedOutcomes += 1;
    } else if (row.status === "NO_ASISTIO") {
      missed += 1;
      week.missed += 1;
      bucket.missed += 1;
    }
  }

  return {
    held,
    missed,
    attendanceRate: held + missed > 0 ? Math.round(100 * held / (held + missed)) : null,
    weeks,
    attendance,
    outcomes,
    unrecordedOutcomes,
  };
}

export type CallDashboardMetrics = ReturnType<typeof callDashboardMetrics>;
