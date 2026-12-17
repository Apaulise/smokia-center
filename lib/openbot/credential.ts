import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import { isAllowedEmail } from "@/lib/auth/allowlist";
import { decrypt, encrypt, safeEqual } from "@/lib/crypto";
import type { LeadsClient } from "@/lib/leads/contact";
import { OPENBOT_PREFIX } from "@/lib/openbot/scope";

// Una credencial por cuenta y entorno. Nunca guardar el bearer recuperable.
export const OPENBOT_KEY = "openbot_leads_read_v1_" + (process.env.VERCEL_ENV ?? "local");

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function issueOpenBot(ownerId: string, email: string) {
  if (!z.uuid().safeParse(ownerId).success || !isAllowedEmail(email)) throw new Error("Cuenta inválida.");
  const token = OPENBOT_PREFIX + ownerId + "." + randomBytes(32).toString("base64url");
  const verifier = JSON.stringify({ hash: digest(token), email });
  const row = {
    owner_id: ownerId,
    key: OPENBOT_KEY,
    value_encrypted: encrypt(verifier, OPENBOT_KEY + ":" + ownerId),
  };
  return { token, row };
}

// El UUID sólo localiza el verificador. Nunca autoriza una consulta por sí solo.
export async function openBotOwner(db: LeadsClient, request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer (ob_ro_([a-f0-9-]{36})\.[\w-]{43})$/i.exec(header);
  if (!match || !z.uuid().safeParse(match[2]).success) return null;
  const [, token, ownerId] = match;
  const { data, error } = await db.from("settings").select("value_encrypted")
    .eq("owner_id", ownerId).eq("key", OPENBOT_KEY).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  try {
    const verified = JSON.parse(decrypt(data.value_encrypted, OPENBOT_KEY + ":" + ownerId));
    return isAllowedEmail(verified.email) && safeEqual(verified.hash, digest(token)) ? ownerId : null;
  } catch {
    return null;
  }
}
