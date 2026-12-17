import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { GET as search } from "../app/api/openbot/leads/route.ts";
import { GET as detail } from "../app/api/openbot/leads/[id]/route.ts";
import { POST as create } from "../app/api/automation/leads/route.ts";
import { PATCH as edit } from "../app/api/automation/leads/[id]/route.ts";
import { POST as status } from "../app/api/automation/leads/[id]/status/route.ts";
import { authorizeAutomation } from "../lib/automation/auth.ts";
import { issueOpenBot, OPENBOT_KEY } from "../lib/openbot/credential.ts";
import { openBotForbidden } from "../lib/openbot/scope.ts";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const id = "33333333-3333-4333-8333-333333333333";
const ctx = { params: Promise.resolve({ id }) };
const root = "/api/openbot/leads";
const email = "owner@example.test";
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: "https://db.example.test",
  SUPABASE_SERVICE_ROLE_KEY: "fake",
  APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  ALLOWED_EMAILS: email,
  AUTOMATION_OWNER_ID: owner,
});
const issued = issueOpenBot(owner, email);
const { token } = issued;
function req(path, method = "GET", key = token) {
  return new Request("https://crm.example.test" + path, {
    method, headers: { authorization: "Bearer " + key, "x-agent": "admin", cookie: "session=fake" },
  });
}

// Prueba las rutas con el cliente Supabase real y un transporte en memoria.
function mockDb(t, state = { row: issued.row }) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { pathname, searchParams: params } = new URL(url);
    const table = pathname.split("/").at(-1);
    calls.push({ table, params, method: options.method });
    const lead = { id, name: "Acme", city: null, status: "CONTACTADO" };
    if (table === "settings") return Response.json(state.row ? [state.row] : []);
    if (table === "leads") {
      if (params.has("id")) return Response.json(params.get("id") === "eq." + id ? [lead] : []);
      return Response.json([lead, { ...lead, id: other }]);
    }
    if (["lead_messages", "lead_activities"].includes(table)) return Response.json([]);
    throw new Error("Tabla imprevista");
  });
  return calls;
}

test("busca por nombre literal, sin estado ni teléfono obligatorios, con paginación", async t => {
  const calls = mockDb(t);
  const response = await search(req(root + "?name=Acme%25_a&limit=1"));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const result = await response.json();
  assert.equal(result.leads[0].id, id);
  assert.equal(result.nextOffset, 1);
  assert.deepEqual(calls.map(c => c.table), ["settings", "leads"]);
  assert.equal(calls[0].params.get("key"), "eq." + OPENBOT_KEY);
  const params = calls[1].params;
  assert.equal(params.get("name"), "ilike.%Acme\\%\\_a%");
  assert.equal(params.get("select"), "id,name,city,status");
  assert.ok(!params.has("status") && !params.has("phone"));
  assert.ok(calls.every(c => c.params.get("owner_id") === "eq." + owner && c.method === "GET"));
});

test("ficha, rubro, lista, actividades y mensajes quedan acotados a la cuenta", async t => {
  const calls = mockDb(t);
  const response = await detail(req(root + "/" + id), ctx);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).lead.id, id);
  assert.deepEqual(calls.map(c => c.table), ["settings", "leads", "lead_activities", "lead_messages"]);
  assert.ok(calls.every(c => c.params.get("owner_id") === "eq." + owner && c.method === "GET"));
  for (const relation of ["industries", "lead_lists"]) {
    assert.equal(calls[1].params.get(relation + ".owner_id"), "eq." + owner);
  }
  for (const { params } of calls.slice(2)) assert.equal(params.get("lead_id"), "eq." + id);
  assert.equal((await detail(req(root + "/" + other), { params: { id: other } })).status, 404);
  assert.equal(calls.length, 6);
});

test("rechaza búsquedas vacías, comodines, filtros de otra cuenta e IDs inválidos", async t => {
  const calls = mockDb(t);
  for (const query of ["", "?name=%20", "?name=*", "?name=%25", "?name=a*", "?name=a&name=b",
    "?name=a&owner_id=" + other, "?name=a&limit=51", "?name=a&offset=-1"]) {
    assert.equal((await search(req(root + query))).status, 400);
  }
  assert.equal((await detail(req(root + "/bad"), { params: { id: "bad" } })).status, 400);
  assert.ok(calls.every(c => c.table === "settings"));
});

test("un token ausente, adulterado, revocado o reemplazado deja de habilitar lecturas", async t => {
  const state = { row: issued.row };
  const calls = mockDb(t, state);
  assert.ok(!JSON.stringify(state.row).includes(token));
  assert.equal((await search(new Request("https://crm.example.test" + root))).status, 401);
  for (const invalid of [token.replace(owner, other), issueOpenBot(owner, email).token, "invalid"]) {
    assert.equal((await search(req(root + "?name=a", "GET", invalid))).status, 401);
  }
  state.row = null;
  assert.equal((await detail(req(root + "/" + id), ctx)).status, 401);
  const next = issueOpenBot(owner, email);
  state.row = next.row;
  assert.equal((await search(req(root + "?name=a"))).status, 401);
  assert.ok(calls.every(c => c.table === "settings"));
  assert.equal((await search(req(root + "?name=a", "GET", next.token))).status, 200);
});

test("ni X-Agent ni una colisión de secretos permiten escribir, incluso sin proxy", async t => {
  const calls = mockDb(t);
  process.env.AUTOMATION_API_SECRET = token;
  assert.equal((await create(req("/api/automation/leads", "POST"))).status, 403);
  assert.equal((await edit(req("/api/automation/leads/" + id, "PATCH"), ctx)).status, 403);
  assert.equal((await status(req("/api/automation/leads/" + id + "/status", "POST"), ctx)).status, 403);
  for (const path of [root, root + "/" + id, "/api/automation/admin/leads", "/configuracion", "/api/jobs/sync"]) {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      assert.equal(openBotForbidden(req(path, method), path), true);
      assert.equal((await search(req(path, method))).status, 403);
    }
    assert.equal(openBotForbidden(req(path), path), !path.startsWith(root));
  }
  const original = "s".repeat(40);
  process.env.AUTOMATION_API_SECRET = original;
  assert.ok(authorizeAutomation(req("/api/automation/leads", "POST", original)).ok);
  assert.equal(calls.length, 0);
});
