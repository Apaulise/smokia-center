import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { register } from "node:module";
import { test } from "node:test";
import { encrypt } from "../lib/crypto.ts";
import { active, beginHold, readHold, updateHold } from "../lib/openbot/holds.ts";
import { eventBody, hasIntervention, holdSchema, hookKey, hookSchema, notifyOpenBot, retryDelivery, DeliveryFailure, shouldPause } from "../lib/openbot/intervention.ts";

// Dentro de este archivo de prueba la cola no sale a Vercel y Supabase no tiene credenciales reales.
const jobs = [];
globalThis.testJobs = jobs;
register("data:text/javascript," + encodeURIComponent(`
  export async function resolve(name, ctx, next) {
    if (name === "server-only") return { shortCircuit: true, url: "data:text/javascript,export default null" };
    if (name === "@vercel/queue") return { shortCircuit: true, url: "data:text/javascript,export const send=(...args)=>globalThis.testJobs.push(args)" };
    if (name === "@/lib/supabase/server") return { shortCircuit: true, url: "data:text/javascript,export const createClient=()=>{throw Error()}" };
    return next(name, ctx);
  }
`));
const { deliverPilotReply } = await import("../lib/chats/pilot-delivery.ts");
const { processIntervention, ensureIntervention } = await import("../lib/openbot/dispatch.ts");
const { createAdminClient } = await import("../lib/supabase/admin.ts");
const { asChats } = await import("../lib/chats/db.ts");
Object.assign(process.env, {
  VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "fake", APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
});
const target = { url: "https://hooks.openbot.run/v1/webhooks/abc-example", secret: "whsec_" + randomBytes(32).toString("base64") };
const scope = { owner: randomUUID(), chat: randomUUID(), account: randomUUID() };

test("las pausas admiten timestamps de Supabase y las nuevas se crean en UTC canónico", () => {
  const stamp = "2026-12-18T11:26:26.889+00:00";
  const h = beginHold(null, stamp);
  assert.equal(h.started, "2026-12-18T11:26:26.889Z");
  assert.equal(holdSchema.parse({ ...h, started: stamp }).started, stamp);
  assert.equal(beginHold(null, "2026-12-18T08:26:26.889-03:00").started, h.started);
  assert.equal(holdSchema.safeParse({ ...h, started: "sin fecha" }).success, false);
});

test("pausa persistente, sin repetición tras reactivar ni cancelación por desetiquetado externo", () => {
  const start = "2026-01-01T00:00:00.000Z";
  assert.equal(hasIntervention(["no_intervenir"]), false);
  assert.equal(shouldPause([" InterVenir "], null, start), true);
  const h = beginHold(null, start);
  assert.equal(beginHold(h, start), h);
  assert.equal(shouldPause([], h, start), true);
  const released = { ...h, released: "2026-01-01T00:01:00.000Z" };
  assert.equal(shouldPause([], released, start), true);
  assert.equal(beginHold(released, start), released);
  const later = "2026-01-01T00:03:00.000Z";
  assert.equal(shouldPause([], released, later), false);
  assert.equal(active(beginHold(released, later), h.episode), false);
});

test("admite los endpoints de OpenBot y rechaza dominios ajenos, URLs con secreto y HTTP", () => {
  const url = target.url.replace("hooks.", "signal.");
  assert.equal(hookSchema.safeParse({ ...target, url }).success, true);
  for (const invalid of [url.replace("signal.", "other."), url.replace(".run/", ".run.invalid/"),
    url.replace("https:", "http:"), url + "/secret", url + "?token=123", url.replace(".run/", ".run@other.test/")]) {
    assert.equal(hookSchema.safeParse({ ...target, url: invalid }).success, false);
  }
});

test("firma el cuerpo exacto, restringe el destino y distingue una prueba de una alerta", async () => {
  assert.equal(hookSchema.safeParse({ ...target, url: target.url.replace(".run/", ".run.invalid/") }).success, false);
  const event = randomUUID();
  const body = eventBody(null, event, new Date().toISOString());
  assert.equal(JSON.parse(body).data.test, true);
  for (const status of [202, 200]) await notifyOpenBot(target, event, body, async (url, { headers, body: sent, redirect }) => {
    assert.equal(url, target.url);
    assert.equal(redirect, "error");
    assert.equal(sent, body);
    assert.equal(headers["X-OpenBot-Delivery-Id"], event);
    const expected = createHmac("sha256", target.secret).update([headers["X-OpenBot-Timestamp"], event, sent].join(".")).digest("hex");
    assert.equal(headers["X-OpenBot-Signature"], "sha256=" + expected);
    return new Response(null, { status });
  });
  assert.deepEqual(retryDelivery(new DeliveryFailure(429, 123), 1), { afterSeconds: 123 });
  assert.deepEqual(retryDelivery(new DeliveryFailure(401), 1), { acknowledge: true });
});

test("Intervenir durante el análisis frena el POST, genera atención y avisa al socio una sola vez con reintento", async t => {
  const db = createAdminClient();
  const partner = randomUUID(), team = randomUUID(), key = hookKey(scope.account);
  const now = new Date().toISOString();
  const conversation = { id: scope.chat, tags: [], tags_synced_at: null, zernio_contact_id: "contact1",
    last_inbound_at: now, zernio_conversation_id: "thread1", team_id: team };
  let settings, attention = 0, posts = 0;
  const alerts = [];
  const json = Response.json.bind(Response);
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    const q = url.searchParams;
    const method = options.method;
    if (url.href === target.url) {
      alerts.push([options.headers["X-OpenBot-Delivery-Id"], options.body]);
      return new Response(null, { status: alerts.length === 1 ? 503 : 202 });
    }
    if (url.hostname !== "database.invalid") {
      if (method === "POST") posts++;
      if (url.pathname.endsWith("/messages")) return json({ messages: [{ id: "dm1", direction: "incoming" }] });
      if (url.pathname.endsWith("/contacts/contact1")) return json({ id: "contact1", tags: ["Intervenir"] });
      throw Error("Ruta desconocida");
    }
    switch (url.pathname.split("/").at(-1)) {
      case "chat_attention_record": attention++; return new Response(null, { status: 204 });
      case "conversations":
        if (method === "PATCH") Object.assign(conversation, JSON.parse(options.body));
        return json([conversation]);
      case "messages": return json([{ id: randomUUID(), platform_message_id: "dm1" }]);
      case "channel_secrets": return json([{ api_key_encrypted: encrypt("test") }]);
      case "channel_accounts": return json([{ team_id: team }]);
      case "team_members": return json([{ owner_id: partner }]);
      case "settings":
        if (q.get("key") === "eq." + key) {
          assert.ok(q.get("owner_id").includes(partner));
          return json([{ owner_id: partner, value_encrypted: encrypt(JSON.stringify(target), partner + ":" + key) }]);
        }
        if (method === "GET") return json(settings ? [settings] : []);
        if (method === "PATCH" && q.get("value_encrypted") !== "eq." + settings.value_encrypted) return json([]);
        settings = { ...settings, ...JSON.parse(options.body) };
        return json([{ id: randomUUID() }]);
      default: throw Error("Tabla desconocida");
    }
  });
  const decision = await deliverPilotReply(asChats(db), { id: scope.account, owner_id: scope.owner, zernio_account_id: "ig1" },
    scope.chat, { inbound: { id: randomUUID(), body: "Hola", attachmentTypes: [], direction: "IN", occurred_at: now }, alreadyAnswered: false },
    { decision: "reply", draft: "¿En qué te puedo ayudar?", tags: [] }, false, async () => true);
  assert.equal(decision, "waiting_for_team");
  assert.equal(posts, 0);
  await ensureIntervention(scope, false);
  assert.equal(attention, 1);
  assert.equal(jobs.length, 1);
  const [topic, payload, options] = jobs[0];
  assert.equal(topic, "instagram-intervenir");
  assert.ok(!payload.includes(scope.chat));
  await assert.rejects(processIntervention(payload), DeliveryFailure);
  assert.equal((await readHold(db, scope)).hold.accepted, false);
  await processIntervention(payload);
  await processIntervention(payload);
  assert.equal(alerts.length, 2);
  assert.deepEqual(alerts[0], alerts[1]);
  assert.equal(alerts[0][0], options.idempotencyKey);
  const event = JSON.parse(alerts[0][1]);
  assert.equal(event.type, "instagram.intervenir");
  assert.equal(event.data.url, "https://smokia-center.vercel.app/leads/chats?c=" + scope.chat);
  assert.deepEqual(Object.keys(event.data).sort(), ["id", "test", "text", "url"]);
  await updateHold(db, scope, h => ({ ...h, released: now, accepted: false }));
  await processIntervention(payload);
  assert.equal(alerts.length, 2);
});
