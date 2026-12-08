import { readCrmPages } from "@/lib/crm/db";
import { createClient } from "@/lib/supabase/server";

export async function listCallContexts() {
  const db = await createClient();
  const [leads, clients] = await Promise.all([
    readCrmPages((from, to) => db.from("leads").select("id,name").order("name").order("id").range(from, to)),
    readCrmPages((from, to) => db.from("crm_clients").select("id,name").order("name").order("id").range(from, to)),
  ]);
  if (leads.error || clients.error) throw new Error("No se pudieron cargar los leads y clientes de la agenda.");
  return { leads: leads.data, clients: clients.data };
}
