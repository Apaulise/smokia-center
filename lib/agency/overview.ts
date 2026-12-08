import { missingCrm } from "@/lib/crm/db";
import { createClient } from "@/lib/supabase/server";

export async function getAgencyDelivery() {
  const db = await createClient();
  const [clients, projects, tasks] = await Promise.all([
    db.from("crm_clients").select("id", { count: "exact", head: true }).in("status", ["active", "onboarding", "renewal"]),
    db.from("crm_projects").select("id,name,status,due_on,crm_clients(name)", { count: "exact" })
      .in("status", ["planned", "in_progress", "review"]).order("due_on", { ascending: true, nullsFirst: false }).order("id").limit(5),
    db.from("crm_tasks").select("id", { count: "exact", head: true }).neq("status", "done"),
  ]);
  const error = clients.error ?? projects.error ?? tasks.error;
  if (error && !missingCrm(error)) throw new Error("No se pudo cargar la operación de la agencia.");
  return { ready: !error, clients: clients.count ?? 0, projects: projects.count ?? 0, activeProjects: projects.data ?? [], tasks: tasks.count ?? 0 };
}
