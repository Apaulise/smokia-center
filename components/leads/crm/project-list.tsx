import Link from "next/link";
import { Spotlight } from "@/components/ui/spotlight";
import { ArrowUpRight } from "lucide-react";
import { ProjectTaskProgress } from "@/components/leads/crm/project-progress";
import { argentinaDay, taskDate, type PersonOption } from "@/lib/crm/model";
import { activeProjectStatuses, projectStatusLabels, type ProjectStatus, type ProjectSummary } from "@/lib/crm/projects/model";

const statusTones: Record<ProjectStatus, string> = {
  planned: "bg-lm-ink/7 text-lm-ink-2",
  in_progress: "bg-lm-signal-soft text-lm-signal-text",
  review: "bg-lm-info/14 text-lm-info",
  done: "bg-lm-success-soft text-lm-success",
  paused: "bg-lm-ink/7 text-lm-ink-2",
};

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${statusTones[status]}`}>
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
      {projectStatusLabels[status]}
    </span>
  );
}

export function ProjectList({ projects, people, showClient = true, empty }: {
  projects: ProjectSummary[];
  people: PersonOption[];
  showClient?: boolean;
  empty: string;
}) {
  if (!projects.length) return <p className="rounded-lm-lg border border-dashed border-lm-line px-4 py-7 text-sm text-lm-ink-2">{empty}</p>;
  const peopleById = new Map(people.map((person) => [person.id, person.label]));
  const today = argentinaDay();
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3">
      {projects.map((project) => {
        const stage = project.stages.find((item) => item.id === project.current_stage_id);
        const owners = project.assigneeIds.map((id) => peopleById.get(id) ?? "Fuera del equipo").join(", ");
        const overdue = project.due_on && project.due_on < today
          && activeProjectStatuses.some((status) => status === project.status);
        return (
          <li key={project.id} className="min-w-0">
            <article className="lm-spotlight grid h-full min-w-0 grid-rows-[1fr_auto_auto] gap-4 rounded-lm-lg border border-lm-line bg-lm-surface/50 p-4 motion-safe:transition-colors hover:border-lm-signal/45 focus-within:border-lm-signal/45">
              <Spotlight />
              <header className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                  <h2 className="min-w-0 flex-1 text-base leading-snug font-semibold wrap-anywhere text-lm-ink">
                    <Link className="inline-flex items-start gap-1 rounded-lm-xs underline-offset-3 after:absolute after:inset-0 after:rounded-lm-lg hover:underline focus-visible:lm-focus"
                      href={`/leads/proyectos/${project.id}`}>
                      {project.name}<ArrowUpRight size={14} className="mt-0.5 shrink-0 text-lm-ink-3" aria-hidden />
                    </Link>
                  </h2>
                  <ProjectStatusBadge status={project.status} />
                </div>
                {showClient ? (
                  <Link className="relative z-10 inline-flex min-h-6 items-center rounded-lm-xs text-sm font-medium wrap-anywhere text-lm-signal-text underline-offset-3 hover:underline focus-visible:lm-focus"
                    href={`/leads/clientes/${project.client_id}`}>{project.clientName}</Link>
                ) : null}
              </header>
              <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2.5 border-t border-lm-line pt-3 text-sm wrap-anywhere text-lm-ink">
                <div><dt className="text-xs text-lm-ink-2">Entrega</dt><dd className={overdue ? "font-medium text-lm-danger" : undefined}>
                  <ProjectDate value={project.due_on} />{overdue ? <span className="sr-only">, vencida</span> : null}
                </dd></div>
                <div><dt className="text-xs text-lm-ink-2">Responsables</dt><dd>{owners || "Sin asignar"}</dd></div>
                {stage ? <div><dt className="text-xs text-lm-ink-2">Etapa actual</dt><dd>{stage.name}</dd></div> : null}
              </dl>
              <ProjectTaskProgress completed={project.completed} total={project.total} />
            </article>
          </li>
        );
      })}
    </ul>
  );
}

export function ProjectDate({ value }: { value: string | null }) {
  return value ? <time dateTime={value}>{taskDate(value)}</time> : <span>Sin fecha</span>;
}
