import { createHash } from "node:crypto";

export function pairingHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function parseTelegramPairing(payload: unknown): { token: string; chatId: number } | null {
  if (payload === null || typeof payload !== "object") return null;
  const message = (payload as { message?: {
    text?: unknown;
    chat?: { id?: unknown; type?: unknown };
    from?: { id?: unknown; is_bot?: unknown };
  } }).message;
  const chatId = message?.chat?.id;
  if (message?.chat?.type !== "private" || typeof chatId !== "number" || !Number.isSafeInteger(chatId)
    || chatId < 1 || chatId > 2 ** 52 - 1 || message.from?.id !== chatId || message.from.is_bot !== false
    || typeof message.text !== "string") return null;
  const match = /^\/start ([A-Za-z0-9_-]{32})$/.exec(message.text);
  return match ? { token: match[1], chatId } : null;
}

type TelegramSendResult =
  | { ok: true }
  | { ok: false; error: string; retrySeconds: number | null; blockSeconds: number };

export async function sendTelegramAlert(
  token: string,
  chatId: number,
  alert: { text: string; action: string; url: string },
  attempt: number,
  fetcher: typeof fetch = fetch,
): Promise<TelegramSendResult> {
  const backoff = 60 * 2 ** (attempt - 1);
  try {
    const response = await fetcher(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: alert.text,
        protect_content: true,
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: [[{ text: alert.action, url: alert.url }]] },
      }),
      redirect: "error",
      signal: AbortSignal.timeout(4_000),
    });
    const body = await response.json().catch(() => null) as null | {
      ok?: boolean;
      error_code?: number;
      parameters?: { retry_after?: number };
      result?: { message_id?: number };
    };
    if (response.ok && body?.ok === true && Number.isInteger(body.result?.message_id)) return { ok: true };
    const status = response.ok ? body?.error_code ?? 502 : response.status;
    if (status === 429) {
      const retry = body?.parameters?.retry_after;
      const delay = typeof retry === "number" && Number.isSafeInteger(retry) && retry > 0
        ? Math.min(retry, 2_147_483_647) : backoff;
      return { ok: false, error: "rate_limited", retrySeconds: delay, blockSeconds: delay };
    }
    if (status === 401) {
      return { ok: false, error: "bot_unauthorized", retrySeconds: 900, blockSeconds: 900 };
    }
    if (status >= 400 && status < 500 && status !== 408) {
      return { ok: false, error: status === 403 ? "chat_forbidden" : "message_rejected", retrySeconds: null, blockSeconds: 0 };
    }
    return { ok: false, error: "telegram_unavailable", retrySeconds: backoff, blockSeconds: 0 };
  } catch {
    return { ok: false, error: "telegram_unavailable", retrySeconds: backoff, blockSeconds: 0 };
  }
}
