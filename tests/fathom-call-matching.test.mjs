import assert from "node:assert/strict";
import test from "node:test";
import { fathomPage, meetingChoice, matchesCall } from "../lib/fathom/model.ts";

test("la sugerencia requiere mismo título y un horario confiable y cercano", () => {
  const call = {
    title: "Diagnóstico con Ágora",
    starts_at: "2026-12-08T10:00:00-03:00",
    status: "REALIZADA",
  };
  const source = {
    recording_id: 1234,
    meeting_title: "diagnostico   con agora",
    created_at: "2026-12-08T13:04:00Z",
  };
  const meeting = (fields) => meetingChoice(fathomPage.parse({ items: [{ ...source, ...fields }] }).items[0], null);

  assert.equal(matchesCall(meeting({ scheduled_start_time: "2026-12-08T13:00:00Z" }), call), true);
  assert.equal(matchesCall(meeting({ recording_start_time: "2026-12-08T13:12:00Z" }), call), true);
  assert.equal(matchesCall(meeting({ recording_start_time: "2026-12-08T13:16:00Z" }), call), false);
  assert.equal(matchesCall(meeting({}), call), false);
  assert.equal(matchesCall(meeting({ meeting_title: "Otro cliente", scheduled_start_time: "2026-12-08T13:00:00Z" }), call), false);
  assert.equal(matchesCall(meeting({ scheduled_start_time: "2026-12-08T13:00:00Z" }), { ...call, status: "CANCELADA" }), false);
});
