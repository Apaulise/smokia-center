import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { mirrorTags, queueTags } from "../lib/chats/tag-write.ts";
import { syncContactTags, syncWorkflowTags } from "../lib/chats/tags.ts";
import { parseWebhookEvent } from "../lib/chats/webhook.ts";
import { readInboxIndex } from "../lib/chats/inbox-index.ts";
import { filterItems, tagsInUse } from "../lib/chats/inbox.ts";
import { tagStatus } from "../lib/chats/tag-status.ts";
import { orderTags } from "../lib/chats/tag-view.ts";
import { applyRoutingSignals, pilotAutoReplyDecision, pilotMeetingOpportunity, prioritizedSignals } from "../lib/chats/pilot.ts";

const account = { id: "account", ownerId: "owner", channel: "INSTAGRAM", zernioAccountId: "z" };
const id = n => String(n).padStart(5, "0");
const row = n => ({
  id: id(n), channel_account_id: account.id, participant_external_id: "p" + n,
  zernio_contact_id: null, tags: [], tags_synced_at: null, last_message_at: null,
});
const contact = n => ({ id: "c" + n, tags: [], platformIdentifier: "p" + n });
const json = body => Response.json(body);

function fakeDb(handler) {
  return createClient("https://test.invalid", "demo", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, options) => handler(new URL(url).searchParams, options) },
  });
}

test("recorre ambos límites, actualiza el último hilo y protege las ediciones simultáneas", async t => {
  const rows = Array.from({ length: 1636 }, (_, i) => row(i));
  const contacts = Array.from({ length: 1371 }, (_, i) => contact(i));
  rows[0].tags = ["agenda"];
  rows[0].tags_synced_at = "2026-01-01T00:00:00Z";
  contacts.at(-1).tags = ["negocio", "agenda"];
  const writes = [];
  const pages = [];
  const db = fakeDb((query, options) => {
    assert.equal(query.get("owner_id"), "eq.owner");
    assert.equal(query.get("channel_account_id"), "eq.account");
    if (options.method === "PATCH") {
      writes.push([query.get("id"), query.get("tags_synced_at"), JSON.parse(options.body).tags]);
      return json(writes.length === 1 ? [] : [{ id: id(1370) }]);
    }
    return json(rows.filter(r => r.id > (query.get("id")?.slice(3) ?? "")).slice(0, 350));
  });
  t.mock.method(globalThis, "fetch", async url => {
    const skip = Number(url.searchParams.get("skip"));
    pages.push(skip);
    assert.equal(url.searchParams.get("accountId"), "z");
    return json({ contacts: contacts.slice(skip, skip + 100), pagination: { total: contacts.length } });
  });
  const report = await syncContactTags(db, account, "demo");
  assert.equal(report.error, null);
  assert.equal(report.conversations, 1636);
  assert.equal(report.matched, 1371);
  assert.equal(report.updated, 100); // 99 identificadores faltantes y un cambio de etiquetas.
  assert.equal(report.unresolved, 1);
  assert.equal(pages.at(-1), 1300);
  assert.deepEqual(writes[0], ["eq.00000", "eq." + rows[0].tags_synced_at, []]);
  assert.deepEqual(writes.slice(1, -1), Array.from({ length: 99 }, (_, i) => ["eq." + id(i + 1), "is.null", []]));
  assert.deepEqual(writes.at(-1), ["eq.01370", "is.null", ["negocio", "agenda"]]);
});

test("flujo propio de Zernio sin pieza en el CRM, cuenta aislada y reenvío idempotente", async t => {
  const chat = row(1);
  const event = parseWebhookEvent({
    event: "workflow.run.completed", workflow: { id: "external" }, execution: { id: "e" },
    contact: { id: "c1" }, conversation: { id: "not-platform-id" },
  });
  let writes = 0;
  const db = fakeDb((query, options) => {
    assert.equal(query.get("owner_id"), "eq.owner");
    if (options.method === "PATCH") {
      writes++;
      assert.equal(query.get("channel_account_id"), "eq.account");
      Object.assign(chat, JSON.parse(options.body));
      return json([{ id: chat.id }]);
    }
    if (query.has("zernio_contact_id")) {
      assert.equal(query.get("channel_account_id"), "in.(account)");
      return json(chat.zernio_contact_id ? [chat] : []);
    }
    assert.equal(query.get("channel_account_id"), "eq.account");
    assert.equal(query.get("participant_external_id"), "eq.p1");
    return json([chat]);
  });
  t.mock.method(globalThis, "fetch", async url => url.pathname.endsWith("/channels")
    ? json({ channels: ["foreign", "z"].map(accountId => ({ accountId, platform: "instagram", platformIdentifier: "p1" })) })
    : json({ contact: { id: "c1", tags: ["intervenir", "negocio"] } }));
  const run = status => syncWorkflowTags(db, [account, { ...account, ownerId: "other", id: "foreign" }], "demo", { ...event, status });
  assert.equal(event.status, "completed");
  assert.deepEqual(await run("running"), { ok: true, changed: false });
  assert.deepEqual(await run(event.status), { ok: true, changed: true });
  assert.deepEqual(await run("failed"), { ok: true, changed: false });
  assert.equal(writes, 1);
  assert.deepEqual(chat.tags, ["intervenir", "negocio"]);
});

test("ni una respuesta incompleta ni una página repetida borran etiquetas o simulan éxito", async t => {
  let writes = 0;
  const db = fakeDb((q, options) => {
    if (options.method !== "GET") writes++;
    return json(q.has("id") ? [] : [{ ...row(1), tags: ["agenda"] }]);
  });
  let page = [{ id: "c1", platformIdentifier: "p1" }];
  t.mock.method(globalThis, "fetch", async () => json({ contacts: page, pagination: { hasMore: true } }));
  assert.ok((await syncContactTags(db, account, "demo")).error);
  page = [contact(2)];
  assert.ok((await syncContactTags(db, account, "demo")).error);
  assert.equal(writes, 0);
});

test("los filtros cuentan también las etiquetas después de los 150 y 1000 primeros chats", async () => {
  const all = Array.from({ length: 1050 }, (_, i) => row(i));
  all[1049].tags = ["Intervenir", "NO_AGENDA"];
  const db = fakeDb(q => {
    assert.equal(q.get("status"), "eq.ACTIVA");
    return json(all.filter(r => r.id > (q.get("id")?.slice(3) ?? "")).slice(0, Number(q.get("limit"))));
  });
  const index = await readInboxIndex(db, "activas");
  assert.equal(index.incomplete, false);
  assert.equal(index.items.length, 1050);
  assert.equal(tagsInUse(index.items).find(t => t.tag === "no_agenda").count, 1);
  const visible = filterItems(index.items, { filter: "todas", tag: "intervenir", search: "" });
  assert.deepEqual(visible.map(chat => chat.id), [id(1049)]);
});

test("las señales operativas no quedan ocultas detrás de las comerciales ni fuera del contexto", () => {
  const tags = ["agenda", "negocio", ...Array(22).fill("otra"), "no_agenda", "intervenir"];
  assert.deepEqual(orderTags(tags, new Map()).slice(0, 2).map(t => t.tag), ["intervenir", "no_agenda"]);
  assert.deepEqual(prioritizedSignals(tags).slice(0, 2), ["no_agenda", "intervenir"]);
});

test("alerta por diferencias, sincronización incompleta o revisión demorada", () => {
  const report = { checkedAt: new Date(0).toISOString(), updated: 36, unresolved: 0 };
  assert.match(tagStatus([report], 1, false, false).text, /36 corregidas/);
  assert.equal(tagStatus([{ ...report, unresolved: 1 }], 1, false, false).warning, true);
  assert.equal(tagStatus([report], 16 * 60000, false, false).warning, true);
  assert.equal(tagStatus([report], 1, false, true).warning, true);
  assert.equal(tagStatus([report], 1, true, false).warning, true);
});

test("intervenir deriva al equipo incluso si ya contestó Zernio, sin reabrir bajas", () => {
  const review = { decision: "reply", tags: ["negocio"], draft: "¿Qué necesitás?", reason: "" };
  const turn = { alreadyAnswered: true };
  const route = decision => applyRoutingSignals({ ...review, decision }, ["Intervenir"]);
  assert.equal(pilotAutoReplyDecision(route("reply"), turn, 0), "handoff");
  assert.equal(pilotAutoReplyDecision(route("wait"), turn, 0), "handoff");
  assert.equal(pilotAutoReplyDecision(route("close"), turn, 0), "skipped");
});

test("no_agenda conserva el chat por texto hasta que hay una nueva aceptación verificable", () => {
  const inbound = { direction: "IN", body: "Prefiero seguir por chat, sin llamada", occurred_at: new Date(0).toISOString(), attachmentTypes: [] };
  const review = { decision: "reply", tags: ["agenda", "negocio"], draft: "¿Te va una llamada?", reason: "", meetingEvidence: inbound.body };
  const route = (draft, body = inbound.body) => applyRoutingSignals({
    ...review, draft, meetingEvidence: pilotMeetingOpportunity(review, { ...inbound, body }),
  }, ["no_agenda"]);
  const decide = result => pilotAutoReplyDecision(result, { inbound, alreadyAnswered: false }, 100);
  assert.equal(route(review.draft).draft, "");
  assert.equal(decide(route("¿Qué horario te sirve?")), "skipped");
  assert.equal(decide(route("¿Cuántas consultas recibís?")), "send");
  assert.equal(decide(route("", "¿Podemos coordinar una llamada?")), "handoff");
});

test("un webhook adelantado no revierte la etiqueta manual ni libera una intervención nueva", async () => {
  let writes = 0;
  const stamp = "2026-11-21T09:00:00Z";
  const db = fakeDb((q, options) => {
    if (options.method === "GET") return json([{ tags: ["agenda"], tags_synced_at: stamp, zernio_contact_id: "c" }]);
    if (++writes === 1) return json([]);
    assert.equal(q.get("tags_synced_at"), "eq." + stamp);
    return json([JSON.parse(options.body)]);
  });
  const result = await mirrorTags(db, row(1), "c", ["agenda"], async () => ["agenda", "intervenir"]);
  assert.deepEqual(result.tags, ["agenda", "intervenir"]);
  assert.equal(writes, 2);
});

test("las operaciones por contacto esperan al cambio anterior aunque falle, sin frenar a otros", async () => {
  const order = [];
  let finish;
  const first = queueTags("a", () => new Promise(resolve => { finish = resolve; }));
  const second = queueTags("a", async () => { order.push("a"); throw Error("red"); });
  const third = queueTags("a", async () => order.push("a2"));
  await queueTags("b", async () => order.push("b"));
  assert.deepEqual(order, ["b"]);
  finish();
  await Promise.all([first, assert.rejects(second, /red/), third]);
  assert.deepEqual(order, ["b", "a", "a2"]);
});

test("la vista previa es acotada y el delta devuelve archivadas sin tirar del índice entero", async () => {
  const all = Array.from({ length: 113 }, (_, i) => ({ ...row(i), status: i === 112 ? "ARCHIVADA" : "ACTIVA" }));
  const db = fakeDb(q => {
    if (q.has("updated_at")) {
      assert.equal(q.has("status"), false);
      return json(q.has("id") ? [] : all.slice(-1));
    }
    assert.equal(q.get("limit"), "80");
    assert.match(q.get("order"), /^last_message_at.desc.nullslast,id.asc/);
    return json(all.slice(0, 80));
  });
  const preview = await readInboxIndex(db, "activas", { preview: true });
  assert.equal(preview.items.length, 80);
  const delta = await readInboxIndex(db, "activas", { since: new Date().toISOString() });
  assert.equal(delta.items[0].status, "ARCHIVADA");
  assert.equal(delta.delta, true);
});
