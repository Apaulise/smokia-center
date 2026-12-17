// ⚠️ SERVICE ROLE — ESTE CLIENTE SALTEA ROW LEVEL SECURITY ⚠️
//
// Ve y modifica los datos de TODOS los usuarios. Sólo se usa desde el webhook
// de Apify, rutas de cron, lib/apify/reconcile.ts, y lib/brand/sync.ts (la
// sincronización con Instagram, Plans/03 §3.2 — pull sin webhook, pero un cron
// tampoco tiene sesión), y la API de automatización (app/api/automation/*,
// lib/automation/*: bearer secret + un solo owner, AUTOMATION_OWNER_ID).
// OpenBot (lib/openbot/http.ts) sólo lee prospectos del dueño verificado
// con su propio token revocable. Nunca comparte la credencial de automatización.
// También el webhook de Zernio y su cron (app/api/zernio/webhook, app/api/jobs/chats-sync,
// lib/chats/ingest.ts: firma HMAC por cuenta, el owner sale de channel_accounts).
// reconcile y sync se llaman también desde una Server Action luego de
// verificar con el cliente normal que el recurso es del usuario logueado.
// Nunca desde un Server Component ni cerca del cliente.
//
// Reglas al usarlo:
//   1. Resolver el owner_id desde la fila que disparó la operación.
//   2. Filtrar por ese owner_id EXPLÍCITAMENTE en cada query.
//   3. Escribirlo explícitamente en cada fila que se inserte.
//
// Es el único lugar del código donde el aislamiento entre usuarios depende del
// código y no de la base. Cualquier cambio acá se revisa a mano.

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import type { Database } from "./database.types";

export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY");

  return createSupabaseClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    key,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
