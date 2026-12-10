import assert from "node:assert/strict";
import test from "node:test";

import { formatTelegramAlert, previewTelegramAlerts } from "../lib/crm/telegram/messages.ts";
import { pairingHash, parseTelegramPairing, sendTelegramAlert } from "../lib/crm/telegram/transport.ts";

const appUrl = "https://altab.example";
const privateChat = 4_112_233_445;
const oneTimeToken = "S4mple-abcdefghijklmnopqrstuvwxyz".slice(0, 32);
const botToken = "12345:fictional-token";

test("los ejemplos conservan mensajes breves y apuntan al chat, llamada y tarea", () => {
  const [dm, call, task] = previewTelegramAlerts();
  assert.match(dm.url, /^https:\/\/altab\.example\/leads\/chats\?c=/);
  assert.match(call.url, /^https:\/\/altab\.example\/leads\/agenda#llamada-/);
  assert.match(task.url, /^https:\/\/altab\.example\/leads\/seguimiento\/tareas#tarea-/);
  assert.match(call.text, /14:15 \(Argentina\)/);
  assert.match(task.text, /Tarea prioritaria de proyecto/);
});

test("el texto no usa el cuerpo del DM ni permite que el dato de contacto agregue otra línea", () => {
  const alert = formatTelegramAlert({
    kind: "instagram", reason: "agenda", label: "@prospecto\r\n‮", target_id: "id&next=elsewhere",
    event_at: "2026-12-08T17:15Z", body: "texto privado del DM",
  }, appUrl);
  assert.equal(alert.text, "Instagram · DM para atender\n@prospecto\nHay una señal para coordinar una llamada.");
  assert.equal(new URL(alert.url).searchParams.get("c"), "id&next=elsewhere");
  assert.equal(new URL(alert.url).searchParams.has("next"), false);
});

test("la vinculación sólo acepta /start de la misma persona por chat privado y un token válido", () => {
  const message = { text: `/start ${oneTimeToken}`, chat: { type: "private", id: privateChat }, from: { id: privateChat, is_bot: false } };
  assert.deepEqual(parseTelegramPairing({ message }), { token: oneTimeToken, chatId: privateChat });
  assert.equal(parseTelegramPairing({ message: { ...message, chat: { ...message.chat, type: "group" } } }), null);
  assert.equal(parseTelegramPairing({ message: { ...message, from: { ...message.from, id: 1 } } }), null);
  assert.equal(parseTelegramPairing({ message: { ...message, from: { ...message.from, is_bot: true } } }), null);
  assert.equal(parseTelegramPairing({ message: { ...message, text: "/start" } }), null);
  assert.match(pairingHash(oneTimeToken), /^[0-9a-f]{64}$/);
  assert.notEqual(pairingHash(oneTimeToken), pairingHash("otro-token"));
});

test("el despacho con transporte simulado usa chat privado y botón accionable", async () => {
  const [alert] = previewTelegramAlerts();
  const result = await sendTelegramAlert(botToken, privateChat, alert, 1, async (url, init) => {
    assert.equal(url, `https://api.telegram.org/bot${botToken}/sendMessage`);
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.deepEqual(JSON.parse(init.body), {
      chat_id: privateChat,
      text: alert.text,
      protect_content: true,
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: [[{ text: alert.action, url: alert.url }]] },
    });
    return Response.json({ ok: true, result: { message_id: 12 } });
  });
  assert.deepEqual(result, { ok: true });
});

test("el despacho respeta retry_after y separa bloqueos de fallas transitorias", async () => {
  const [alert] = previewTelegramAlerts();
  const mock = (body, status) => async () => Response.json(body, { status });
  assert.deepEqual(await sendTelegramAlert(botToken, privateChat, alert, 2,
    mock({ parameters: { retry_after: 75 }, error_code: 429 }, 429)), {
    ok: false, error: "rate_limited", retrySeconds: 75, blockSeconds: 75,
  });
  assert.deepEqual(await sendTelegramAlert(botToken, privateChat, alert, 2, mock({}, 503)), {
    ok: false, error: "telegram_unavailable", retrySeconds: 120, blockSeconds: 0,
  });
  assert.deepEqual(await sendTelegramAlert(botToken, privateChat, alert, 4, mock({}, 403)), {
    ok: false, error: "chat_forbidden", retrySeconds: null, blockSeconds: 0,
  });
  assert.deepEqual(await sendTelegramAlert(botToken, privateChat, alert, 3, async () => {
    throw new Error("timeout");
  }), { ok: false, error: "telegram_unavailable", retrySeconds: 240, blockSeconds: 0 });
});
