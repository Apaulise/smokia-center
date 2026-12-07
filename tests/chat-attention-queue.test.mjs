import assert from "node:assert/strict";
import { test } from "node:test";
import { handoffReason } from "../lib/chats/attention-case.ts";
import { parseReplay, replayCases, replayOutcome } from "../lib/chats/attention-replay.ts";

test("una reunión con evidencia se registra aunque Zernio ya haya contestado", () => {
  assert.equal(handoffReason("skipped", "Sí, quiero coordinar una llamada."), "meeting");
  assert.equal(handoffReason("skipped", null), null);
});

test("un aviso necesita intervención y omite respuestas enviadas o ya derivadas", () => {
  assert.equal(handoffReason("handoff", null), "review");
  assert.equal(handoffReason("delivery_unconfirmed", null), "unconfirmed");
  assert.equal(handoffReason("sent", "Aunque haya evidencia"), null);
  assert.equal(handoffReason("waiting_for_team", "Ya recibió el aviso"), null);
});

test("el simulador aplica la misma decisión de envío y excluye DMs directos", () => {
  const now = Date.parse("2026-12-07T18:00:00Z");
  const review = { decision: "reply", tags: ["negocio"], reason: "Caso ficticio", draft: "¿Cuántas consultas reciben al día?" };
  for (const item of replayCases.filter(({ id }) => id !== "agenda")) {
    const parsed = parseReplay(item.transcript, now);
    assert.ok(parsed);
    assert.equal(replayOutcome(item.automated, parsed, review, now, item.simulateError ?? false), item.expected, item.id);
  }
  assert.equal(parseReplay("sin interlocutor", now), null);
});
