import { acquisitionSources } from "@/lib/leads/acquisition";
import { orSafeTerm } from "@/lib/leads/search";
import { STAGE_GROUP, STAGE_GROUPS } from "@/lib/leads/status";
import { createClient } from "@/lib/supabase/server";

export const pipelineColumns = [...STAGE_GROUPS.filter((stage) => stage !== "Cierre"), "Ganados", "Perdidos"] as const;
export type PipelineColumn = (typeof pipelineColumns)[number];
export const pipelinePageSize = 10;

const statuses = {
  ...STAGE_GROUP,
  Ganados: ["CERRADO_GANADO"],
  Perdidos: ["CERRADO_PERDIDO", "DESCARTADO"],
} as const;

export async function getPipeline(query: string, source: string, only?: PipelineColumn, page = 1) {
  const db = await createClient();
  const term = orSafeTerm(query);
  const knownSource = acquisitionSources.some(({ value }) => value === source);
  const columns = only ? [only] : pipelineColumns;
  const start = (page - 1) * pipelinePageSize;

  return Promise.all(columns.map(async (column) => {
    let request = db.from("leads")
      .select("id,name,status,acquisition_source,lead_lists(name)", { count: "exact" })
      .in("status", statuses[column]);
    if (term) request = request.or(`name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`);
    if (knownSource) request = request.eq("acquisition_source", source);
    const { data, error, count } = await request.order("created_at", { ascending: false })
      .order("id").range(start, start + pipelinePageSize - 1);
    if (page > 1 && error?.code === "PGRST103") return { column, rows: [], total: 0 };
    if (error) throw new Error("No se pudo cargar el embudo comercial.");
    return { column, rows: data ?? [], total: count ?? 0 };
  }));
}

export async function getPipelineLists() {
  const { data, error } = await (await createClient()).from("lead_lists").select("id,name,source")
    .order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error("No se pudieron cargar las listas.");
  return data;
}
