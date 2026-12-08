import type { Tables } from "@/lib/supabase/database.types";

export const projectStatuses = ["planned", "in_progress", "review", "done", "paused"] as const;
export type ProjectStatus = (typeof projectStatuses)[number];
export const projectStatusLabels: Record<ProjectStatus, string> = {
  planned: "Por arrancar", in_progress: "En curso", review: "En revisión", done: "Entregado", paused: "Pausado",
};
export const activeProjectStatuses = ["planned", "in_progress", "review"] as const;

export type ProjectStage = Pick<Tables<"crm_project_stages">, "id" | "name" | "position">;
export type Project = Tables<"crm_projects"> & {
  clientName: string;
  stages: ProjectStage[];
  assigneeIds: string[];
};
export type ProjectSummary = Project & { total: number; completed: number };
