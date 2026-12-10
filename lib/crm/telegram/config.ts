import "server-only";

type Config = { mode: "off" } | { mode: "preview" } |
  { mode: "live"; token: string; username: string; webhookSecret: string; appUrl: string };

export function telegramConfig(): Config {
  const mode = process.env.ALTAB_TELEGRAM_MODE;
  const token = process.env.ALTAB_TELEGRAM_BOT_TOKEN ?? "";
  const username = process.env.ALTAB_TELEGRAM_BOT_USERNAME ?? "";
  const webhookSecret = process.env.ALTAB_TELEGRAM_WEBHOOK_SECRET ?? "";
  let appUrl: URL | null = null;
  try {
    appUrl = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "");
  } catch {
    // Una URL pública válida es necesaria para abrir enlaces desde Telegram.
  }
  const live = mode === "live" && /^[0-9]+:[A-Za-z0-9_-]+$/.test(token)
    && /^[A-Za-z0-9_]{5,32}$/.test(username) && /^[A-Za-z0-9_-]{32,256}$/.test(webhookSecret)
    && Boolean(process.env.CRON_SECRET) && appUrl?.protocol === "https:"
    && !appUrl.username && !appUrl.password
    && !/^(localhost|127\.|\[::1\])/i.test(appUrl.hostname);
  if (live && appUrl) {
    return { mode: "live", token, username, webhookSecret, appUrl: appUrl.origin };
  }
  return mode === "preview" ? { mode: "preview" } : { mode: "off" };
}
