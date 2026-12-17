import { z } from "zod";

import { getLeadForAutomation } from "@/lib/automation/leads";
import { openBotOwner } from "@/lib/openbot/credential";
import { createAdminClient } from "@/lib/supabase/admin";

const searchSchema = z.strictObject({
  // PostgREST interpreta * como %. El resto de los comodines se escapa para ILIKE.
  name: z.string().trim().min(1).max(120).regex(/[\p{L}\p{N}]/u).regex(/^[^*\p{Cc}]+$/u),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

// SERVICE ROLE. Sólo GET. Sin cookies, X-Agent, ni owner recibido por parámetro.
export async function readOpenBot(request: Request, id?: string) {
  if (request.method !== "GET") return json({ error: "Acceso de solo lectura." }, 403);
  try {
    const db = createAdminClient();
    const owner = await openBotOwner(db, request);
    if (!owner) return json({ error: "No autorizado." }, 401);
    const params = new URL(request.url).searchParams;
    if (id !== undefined) {
      if (!z.uuid().safeParse(id).success || params.size) return json({ error: "Ficha inválida." }, 400);
      const result = await getLeadForAutomation(db, owner, id);
      return result ? json(result) : json({ error: "Prospecto no encontrado." }, 404);
    }

    const parsed = searchSchema.safeParse(Object.fromEntries(params));
    if (!parsed.success || params.getAll("name").length !== 1) {
      return json({ error: "Indicá un nombre válido en name. Podés incluir limit y offset." }, 400);
    }
    const { name, offset, limit } = parsed.data;
    const literal = name.replace(/[\\%_]/g, "\\$&");
    const { data, error } = await db.from("leads").select("id, name, city, status")
      .eq("owner_id", owner).ilike("name", "%" + literal + "%")
      .order("name").order("id").range(offset, offset + limit);
    if (error) throw error;
    const leads = data.slice(0, limit);
    return json({ leads, count: leads.length, nextOffset: data.length > limit ? offset + limit : null });
  } catch {
    return json({ error: "No se pudo consultar el CRM." }, 503);
  }
}
