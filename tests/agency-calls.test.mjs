import assert from "node:assert/strict";
import test from "node:test";

import { callDashboardMetrics, callDashboardWindow, isUpcomingCall, matchesCallType } from "../lib/leads/appointments/dashboard.ts";

test("las métricas separan asistencia, resultado comercial y turnos todavía abiertos", () => {
  const now = new Date("2026-12-08T18:00:00Z");
  const row = (status, call_type, call_outcome, starts_at = "2026-12-07T18:00:00Z") =>
    ({ status, starts_at, call_type, call_outcome });
  const metrics = callDashboardMetrics([
    row("REALIZADA", "discovery", "follow_up"),
    row("REALIZADA", null, null),
    row("NO_ASISTIO", "sales", null),
    row("AGENDADA", "sales", null),
    row("CANCELADA", "sales", null),
    row("REALIZADA", "sales", "won", "2026-12-10T18:00:00Z"),
    row("REALIZADA", "sales", "won", "2026-11-03T18:00:00Z"),
  ], now);
  assert.equal(metrics.held, 2);
  assert.equal(metrics.missed, 1);
  assert.equal(metrics.attendanceRate, 67);
  assert.equal(metrics.unrecordedOutcomes, 1);
  assert.equal(metrics.outcomes.find(({ outcome }) => outcome === "follow_up").count, 1);
  assert.equal(metrics.outcomes.find(({ outcome }) => outcome === "won").count, 0);
  assert.equal(metrics.attendance.find(({ type }) => type === "untyped").held, 1);
});

test("la semana empieza en horario de Buenos Aires y las próximas requieren un turno vigente", () => {
  const now = new Date("2026-12-07T01:00:00Z");
  assert.equal(callDashboardWindow(now).to, "2026-12-07T03:00:00.000Z");
  assert.equal(isUpcomingCall({ status: "CONFIRMADA", starts_at: "2026-12-07T01:00:00Z" }, now), true);
  assert.equal(isUpcomingCall({ status: "NO_ASISTIO", starts_at: "2026-12-07T02:00:00Z" }, now), false);
  assert.equal(isUpcomingCall({ status: "AGENDADA", starts_at: "2026-12-07T00:30:00Z" }, now), false);
  assert.equal(matchesCallType({ call_type: null }, "untyped"), true);
  assert.equal(matchesCallType({ call_type: "discovery" }, "untyped"), false);
});
