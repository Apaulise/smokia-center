import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { telegramConfig } from "@/lib/crm/telegram/config";
import { asTelegram } from "@/lib/crm/telegram/db";
import { formatTelegramAlert, previewTelegramAlerts } from "@/lib/crm/telegram/messages";
import { sendTelegramAlert } from "@/lib/crm/telegram/transport";
import { safeEqual } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

const headers = { "Cache-Control": "no-store" };
const BATCH_SIZE = 8;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || !authorization || !safeEqual(authorization, `Bearer ${secret}`)) {
    return Response.json({ error: "No autorizado." }, { status: 401, headers });
  }
  const config = telegramConfig();
  if (config.mode === "off") return Response.json({ status: "paused" }, { headers });
  if (config.mode === "preview") {
    return Response.json({ status: "simulated", sent: 0, examples: previewTelegramAlerts() }, { headers });
  }

  const db = asTelegram(createAdminClient());
  const run = randomUUID();
  const { data: acquired, error: leaseError } = await db.rpc("crm_telegram_acquire", { p_run: run });
  if (leaseError) return Response.json({ status: "unavailable" }, { status: 503, headers });
  if (!acquired) return Response.json({ status: "deferred" }, { headers });

  let sent = 0;
  let retrying = 0;
  let rejected = 0;
  try {
    for (let index = 0; index < BATCH_SIZE; index += 1) {
      if (index > 0) await delay(1100);
      const { data, error } = await db.rpc("crm_telegram_claim", { p_run: run });
      if (error) throw new Error("telegram claim failed");
      const next = data?.[0];
      if (!next) break;

      const alert = formatTelegramAlert(next, config.appUrl);
      const result = await sendTelegramAlert(config.token, next.chat_id, alert, next.attempts);
      const retry = !result.ok && next.attempts < 5 ? result.retrySeconds : null;
      const { data: recorded, error: recordError } = await db.rpc("crm_telegram_record", {
        p_run: run,
        p_owner: next.owner_id,
        p_event: next.event_key,
        p_error: result.ok ? null : result.error,
        p_retry_seconds: retry,
        p_block_seconds: result.ok ? 0 : result.blockSeconds,
      });
      if (recordError || !recorded) throw new Error("telegram record failed");
      if (result.ok) sent += 1;
      else if (retry !== null) retrying += 1;
      else rejected += 1;
      if (!result.ok && result.blockSeconds > 0) break;
    }
    return Response.json({ status: "processed", sent, retrying, rejected }, { headers });
  } catch {
    return Response.json({ status: "unavailable", sent, retrying, rejected }, { status: 503, headers });
  } finally {
    await db.rpc("crm_telegram_release", { p_run: run });
  }
}
