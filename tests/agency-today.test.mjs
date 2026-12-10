import assert from "node:assert/strict";
import test from "node:test";

import { rankAgencyDms } from "../lib/agency/today.ts";

const now = Date.parse("2026-12-08T19:00:00.000Z");
const fresh = "2026-12-08T16:00:00.000Z";
const old = "2026-12-06T19:00:00.000Z";
const dm = (id, changes = {}) => ({
  id,
  channel: "INSTAGRAM",
  status: "ACTIVA",
  last_message_at: fresh,
  last_inbound_at: fresh,
  participant_handle: id,
  tags: [],
  ...changes,
});

test("Hoy pone primero los DMs abiertos con señales comerciales, sin ocultar conversaciones pendientes", () => {
  const result = rankAgencyDms([
    dm("interes", { tags: ["Negocio"] }),
    dm("cierre", { tags: ["Agenda"] }),
    dm("consulta"),
    dm("ventana-cerrada", { tags: ["Agenda"], last_inbound_at: old, last_message_at: old }),
    dm("ya-contestado", { last_message_at: "2026-12-08T17:00:00.000Z" }),
    dm("archivado", { status: "ARCHIVADA" }),
  ], now);
  assert.deepEqual(result.map(({ id }) => id), ["cierre", "interes", "consulta", "ventana-cerrada"]);
  assert.equal(result[0].label, "Posible llamada");
  assert.equal(result[3].windowMs, 0);
});

test("Hoy no aplica la clasificación de una revisión anterior al mensaje vigente", () => {
  const result = rankAgencyDms([
    dm("revision-anterior", { assistant: { source_at: old, decision: "reply", tags: ["agenda"] } }),
    dm("revision-actual", { assistant: { source_at: fresh, decision: "reply", tags: ["agenda"] } }),
  ], now);
  assert.deepEqual(result.map(({ label }) => label), ["Posible llamada", "Por responder"]);
});
