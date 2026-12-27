import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDelay, liveCursor } from "../lib/chats/live-thread.ts";

test("DM visible: solapa entregas tardías, excluye IDs locales y acepta mensajes simultáneos", () => {
  const id = "2e7bc7e3-1a1e-478a-91a5-728d7b1473e4";
  const stamp = { id, occurred_at: "2026-01-01T00:00:10Z" };
  assert.equal(liveCursor([]), null);
  assert.deepEqual(liveCursor([stamp, { id: "local-1", occurred_at: "2026-01-01T00:01:00Z" }]),
    { ids: [id], since: "2026-01-01T00:00:05.000Z" });
});

test("DM visible: recupera rápido y limita el tráfico ante errores", () => {
  assert.deepEqual([0,1,2,10].map(checkDelay), [850,1700,3400,8000]);
});
