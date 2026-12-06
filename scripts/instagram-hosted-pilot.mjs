import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { createClient } from "@supabase/supabase-js";

import { decrypt, encrypt } from "../lib/crypto.ts";
import { HOSTED_PILOT_KEY, hostedPilotBinding, hostedPilotConfig } from "../lib/chats/pilot-hosted.ts";

const [mode = "status", ...options] = process.argv.slice(2);
const requestedScope = options.includes("--all-new") ? "new_chats" : options.includes("--single") ? "single" : undefined;
const positional = options.filter((argument) => !argument.startsWith("--"));
const [hubEnvPath] = positional;
if (!["status", "off", "observe", "auto"].includes(mode) || positional.length > 1 ||
    options.filter((argument) => argument.startsWith("--")).length !== Number(Boolean(requestedScope)) ||
    ((hubEnvPath || requestedScope) && mode !== "observe" && mode !== "auto")) {
  throw new Error("Uso: npm run instagram:pilot -- status|off|observe|auto [--all-new|--single] [ruta al .env del Hub].");
}

const env = { ...parseEnv(readFileSync(".env.local", "utf8")), ...process.env };
for (const name of ["APP_ENCRYPTION_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "CHAT_PILOT_TRIAL_CHAT_ID"]) {
  if (!env[name]) throw new Error(`Falta ${name} en la configuración local.`);
}
process.env.APP_ENCRYPTION_KEY = env.APP_ENCRYPTION_KEY;
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.CHAT_PILOT_CONFIG_WRITE_KEY || env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } });
const { data: chat, error: chatError } = await db.from("conversations").select("id,channel_account_id,participant_handle")
  .eq("id", env.CHAT_PILOT_TRIAL_CHAT_ID).eq("channel", "INSTAGRAM").eq("status", "ACTIVA").maybeSingle();
if (chatError || !chat) throw new Error("No se encontró el chat activo configurado para el piloto.");
const { data: account, error: accountError } = await db.from("channel_accounts").select("id,owner_id,handle")
  .eq("id", chat.channel_account_id).eq("channel", "INSTAGRAM").eq("status", "ACTIVA").maybeSingle();
if (accountError || !account) throw new Error("La cuenta de Instagram del chat no está activa.");

const { data: detail, error: detailError } = await db.from("settings").select("value_encrypted")
  .eq("owner_id", account.owner_id).eq("key", HOSTED_PILOT_KEY).maybeSingle();
if (detailError) throw new Error("No se pudo leer la configuración del piloto.");
const binding = hostedPilotBinding(account.owner_id);
const current = detail ? hostedPilotConfig.parse(JSON.parse(decrypt(detail.value_encrypted, binding))) : null;
if (current && (current.chatId !== chat.id || current.accountId !== account.id)) {
  throw new Error("Ya hay un piloto configurado para otro chat de esa cuenta.");
}
if (mode === "auto" && !current) throw new Error("Configurá primero el puente en modo observe.");
const scope = requestedScope ?? current?.scope ?? "single";
const scopeChanged = current?.scope !== scope;
const now = new Date().toISOString();
const next = mode === "status" ? current : hostedPilotConfig.parse({
  mode, token: current?.token ?? randomBytes(32).toString("base64url"), accountId: account.id, chatId: chat.id,
  scope,
  newChatsFrom: scope === "new_chats" ? (scopeChanged ? now : current.newChatsFrom) : undefined,
  autoFrom: current?.mode === "auto" && mode === "auto" && !scopeChanged ? current.autoFrom : now,
});

if (mode !== "status") {
  const { error } = await db.from("settings").upsert({ owner_id: account.owner_id, key: HOSTED_PILOT_KEY,
    value_encrypted: encrypt(JSON.stringify(next), binding) }, { onConflict: "owner_id,key" });
  if (error) throw new Error("No se pudo guardar el modo del piloto.");
}
if (hubEnvPath) {
  const url = new URL(env.CHAT_PILOT_HOSTED_CRM_URL || env.NEXT_PUBLIC_APP_URL || "");
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("NEXT_PUBLIC_APP_URL debe ser la URL HTTPS del CRM.");
  let file = readFileSync(hubEnvPath, "utf8");
  for (const [name, value] of Object.entries({ ALTAB_INSTAGRAM_PILOT_CRM_URL: url.origin,
    ALTAB_INSTAGRAM_PILOT_CRM_OWNER_ID: account.owner_id, ALTAB_INSTAGRAM_PILOT_TOKEN: next.token,
    ALTAB_INSTAGRAM_PILOT_CHAT_ID: chat.id, ALTAB_INSTAGRAM_PILOT_CHAT_IDS: "",
    ALTAB_INSTAGRAM_PILOT_DISCOVER_NEW_CHATS: next.scope === "new_chats" ? "1" : "" })) {
    const pattern = new RegExp(`^${name}=[^\\r\\n]*`, "m");
    file = pattern.test(file) ? file.replace(pattern, () => `${name}=${value}`) : `${file.trimEnd()}\n${name}=${value}\n`;
  }
  writeFileSync(hubEnvPath, file);
}
console.log(JSON.stringify({ mode: next?.mode ?? "off", scope: next?.scope ?? "single", account: account.handle,
  ...(next?.scope === "new_chats" ? { newChatsFrom: next.newChatsFrom, autoFrom: next.autoFrom } : { contact: chat.participant_handle }),
  hubConfigured: Boolean(hubEnvPath) }));
