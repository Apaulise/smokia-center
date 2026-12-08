import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { ProjectEditor } from "@/components/leads/crm/project-editor";
import { ProjectDate, ProjectStatusBadge } from "@/components/leads/crm/project-list";
import { ProjectSourceBrief } from "@/components/leads/crm/project-source-brief";
import { actionSize } from "@/components/leads/crm/styles";
import { TaskBoard } from "@/components/leads/crm/task-board";
import { ButtonLink } from "@/components/ui/button";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";
import { argentinaDay } from "@/lib/crm/model";
import { getProject, listProjectClients } from "@/lib/crm/projects/queries";
import { getTaskPeople, listTasks, taskContexts } from "@/lib/crm/queries";
import { getProjectSourceBrief } from "@/lib/fathom/project-brief-queries";

export const metadata = { title: "Detalle del proyecto" };

async function SourceBrief({ projectId }: { projectId: string }) {
  const sourceBrief = await getProjectSourceBrief(projectId);
  return sourceBrief ? <ProjectSourceBrief {...sourceBrief} /> : null;
}

export default async function ProjectPage({ params }: PageProps<"/leads/proyectos/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [{ ready, project }, assignment, { ready: tasksReady, tasks }] = await Promise.all([
    getProject(id), getTaskPeople(), listTasks("project", id),
  ]);
  if (!ready) return <p className="p-6 text-sm text-lm-ink-2">Proyectos requiere la migración de este entorno.</p>;
  if (!project) notFound();
  const client = { value: project.client_id, label: project.clientName };
  const [clients, contexts] = await Promise.all([
    tasks.length ? [client] : listProjectClients(),
    taskContexts(tasks, { kind: "client", id: project.client_id }),
  ]);
  const owners = project.assigneeIds.map((member) => assignment.people.find((person) => person.id === member)?.label ?? "Fuera del equipo").join(", ");
  const fixedProject = { id, clientId: project.client_id, label: project.name };

  return (
    <>
      <HeaderBar breadcrumb="Gestor de Leads / Proyectos / Detalle" />
      <div className="mx-auto grid w-full max-w-5xl gap-5 px-4 py-7 sm:px-6 lg:px-8">
        <ButtonLink className={`${actionSize} w-fit`} href="/leads/proyectos" variant="ghost">
          <ArrowLeft size={16} aria-hidden />Proyectos
        </ButtonLink>
        <PageHeading title={project.name} description={<ProjectStatusBadge status={project.status} />} action={
          <ProjectEditor project={project} people={assignment.people} clients={clients} hasTasks={tasks.length > 0} />
        } />
        <section aria-label="Datos del proyecto" className="rounded-lm-lg border border-lm-line bg-lm-surface/50 px-4 py-3">
          <dl className="grid gap-4 text-sm wrap-anywhere text-lm-ink sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-xs text-lm-ink-2">Cliente</dt><dd>
              <ButtonLink variant="ghost" className="mt-1 h-auto min-h-7 max-w-full whitespace-normal px-0 text-left text-lm-signal-text"
                href={`/leads/clientes/${project.client_id}`}>{project.clientName}</ButtonLink>
            </dd></div>
            <div><dt className="text-xs text-lm-ink-2">Responsables</dt><dd className="mt-1">{owners || "Sin asignar"}</dd></div>
            <div><dt className="text-xs text-lm-ink-2">Inicio</dt><dd className="mt-1"><ProjectDate value={project.starts_on} /></dd></div>
            <div><dt className="text-xs text-lm-ink-2">Entrega</dt><dd className="mt-1"><ProjectDate value={project.due_on} /></dd></div>
          </dl>
        </section>
        <section className="grid min-w-0 gap-3" aria-labelledby="project-tasks">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="project-tasks" className="font-semibold text-lm-ink">Tareas del proyecto</h2>
            {tasksReady ? <ButtonLink className={actionSize} href={`/leads/seguimiento/tareas?vista=tablero&cliente=${project.client_id}&proyecto=${id}`}>Ver tablero</ButtonLink> : null}
          </div>
          {tasksReady ? (
            <TaskBoard tasks={tasks} {...assignment} contexts={contexts} projects={[fixedProject]} today={argentinaDay()} fixedProject={fixedProject} />
          ) : <p role="status" className="text-sm text-lm-ink-2">Las tareas requieren la migración de este entorno.</p>}
        </section>
        <section className="grid gap-3" aria-labelledby="project-stages">
          <h2 id="project-stages" className="font-semibold text-lm-ink">Etapas</h2>
          {project.stages.length ? (
            <ol className="flex flex-wrap gap-2">
              {project.stages.map((stage, index) => {
                const current = stage.id === project.current_stage_id;
                return <li key={stage.id} aria-current={current ? "step" : undefined}
                  className={`min-w-0 rounded-lm-md border px-3 py-2 text-sm wrap-anywhere ${current ? "border-lm-signal bg-lm-signal-soft text-lm-signal-text" : "border-lm-line text-lm-ink-2"}`}>
                  {index + 1}. {stage.name}{current ? " (actual)" : ""}
                </li>;
              })}
            </ol>
          ) : <p className="text-sm text-lm-ink-2">Agregá etapas desde Editar proyecto.</p>}
        </section>
        <Suspense fallback={null}><SourceBrief projectId={id} /></Suspense>
      </div>
    </>
  );
}
