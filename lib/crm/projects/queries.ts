import { cache } from "react";
import { missingCrm, readCrmPages } from "@/lib/crm/db";
import type { ProjectOption } from "@/lib/crm/model";
import { activeProjectStatuses, type Project, type ProjectStatus, type ProjectSummary } from "@/lib/crm/projects/model";
import { createClient } from "@/lib/supabase/server";
import { orSafeTerm } from "@/lib/leads/search";

const projectColumns = "*,crm_clients(name),crm_project_stages!crm_project_stages_project_id_fkey(id,name,position),crm_project_assignees(user_id)";
const summaryColumns = `${projectColumns},total_tasks:crm_tasks!crm_task_project_client(count),completed_tasks:crm_tasks!crm_task_project_client(count)`;
const pageColumns = `${summaryColumns},assignment_filter:crm_project_assignees()`;
export const PROJECT_PAGE_SIZE = 12;

type ProjectRow = Omit<Project, "clientName" | "stages" | "assigneeIds"> & {
  crm_clients: { name: string } | null;
  crm_project_stages: Project["stages"];
  crm_project_assignees: { user_id: string }[];
};
type ProjectSummaryRow = ProjectRow & {
  total_tasks: { count: number }[];
  completed_tasks: { count: number }[];
};

function toProject({ crm_clients, crm_project_stages, crm_project_assignees, ...row }: ProjectRow): Project {
  return {
    ...row,
    clientName: crm_clients?.name ?? "Cliente",
    stages: crm_project_stages.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id)),
    assigneeIds: crm_project_assignees.map(({ user_id }) => user_id),
  };
}

function toSummary({ total_tasks, completed_tasks, ...row }: ProjectSummaryRow): ProjectSummary {
  return {
    ...toProject(row),
    total: total_tasks[0]?.count ?? 0,
    completed: completed_tasks[0]?.count ?? 0,
  };
}

function checkRead(error: { code: string } | null, message = "No se pudieron cargar los proyectos.") {
  if (error && !missingCrm(error)) throw new Error(message);
}

export const listProjectOptions = cache(async (): Promise<ProjectOption[]> => {
  const db = await createClient();
  const { data, error } = await readCrmPages((from, to) =>
    db.from("crm_projects").select("id,name,client_id").order("name").order("id").range(from, to));
  checkRead(error, "No se pudieron cargar las opciones de proyectos.");
  return data.map(({ id, name, client_id }) => ({ id, label: name, clientId: client_id }));
});

export const listProjectClients = cache(async () => {
  const db = await createClient();
  const { data, error } = await readCrmPages((from, to) =>
    db.from("crm_clients").select("id,name").order("name").order("id").range(from, to));
  checkRead(error, "No se pudieron cargar las opciones de clientes.");
  return data.map(({ id, name }) => ({ value: id, label: name }));
});

export const listProjects = cache(async (clientId?: string) => {
  const db = await createClient();
  const { data, error } = await readCrmPages((from, to) => {
    const query = db.from("crm_projects").select(summaryColumns).eq("completed_tasks.status", "done");
    if (clientId) query.eq("client_id", clientId);
    return query.order("name").order("id").range(from, to);
  });
  checkRead(error);
  return { ready: !error, projects: data.map(toSummary) };
});

export async function listProjectPage({ clientId, status, assignee, page, text }: {
  clientId?: string;
  status?: ProjectStatus;
  assignee?: string;
  page: number;
  text?: string;
}) {
  const db = await createClient();
  const query = db.from("crm_projects").select(pageColumns, { count: "exact" }).eq("completed_tasks.status", "done");
  if (clientId) query.eq("client_id", clientId);
  if (status) query.eq("status", status);
  const term = text ? orSafeTerm(text) : "";
  if (term) query.ilike("name", `%${term}%`);
  if (assignee === "sin-responsable") query.is("assignment_filter", null);
  else if (assignee) query.eq("assignment_filter.user_id", assignee).not("assignment_filter", "is", null);
  const from = (page - 1) * PROJECT_PAGE_SIZE;
  const { data, error, count } = await query.order("created_at", { ascending: false }).order("id")
    .range(from, from + PROJECT_PAGE_SIZE - 1);
  if (page > 1 && error?.code === "PGRST103") return { ready: true, count: 0, projects: [] };
  checkRead(error);
  return { ready: !error, count: count ?? 0, projects: (data ?? []).map(toSummary) };
}

export async function getProjectMetrics(today: string, lastDay: string) {
  const db = await createClient();
  const [active, openTasks, dueSoon] = await Promise.all([
    db.from("crm_projects").select("id", { count: "exact", head: true }).in("status", activeProjectStatuses),
    db.from("crm_tasks").select("id", { count: "exact", head: true }).not("project_id", "is", null).neq("status", "done"),
    db.from("crm_projects").select("id", { count: "exact", head: true }).in("status", activeProjectStatuses)
      .gte("due_on", today).lte("due_on", lastDay),
  ]);
  for (const { error } of [active, openTasks, dueSoon]) checkRead(error, "No se pudieron consultar los indicadores de proyectos.");
  return {
    active: active.count ?? 0,
    openTasks: openTasks.count ?? 0,
    dueSoon: dueSoon.count ?? 0,
  };
}

export const getProject = cache(async (id: string) => {
  const db = await createClient();
  const { data, error } = await db.from("crm_projects").select(projectColumns).eq("id", id).maybeSingle();
  checkRead(error);
  return { ready: !error, project: data ? toProject(data) : null };
});
