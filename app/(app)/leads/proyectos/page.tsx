import { CalendarClock, FolderKanban, ListTodo } from "lucide-react";
import Form from "next/form";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CrmPicker } from "@/components/leads/crm/picker";
import { ProjectEditor } from "@/components/leads/crm/project-editor";
import { ProjectList } from "@/components/leads/crm/project-list";
import { actionSize } from "@/components/leads/crm/styles";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";
import { argentinaDay } from "@/lib/crm/model";
import { projectStatuses, projectStatusLabels } from "@/lib/crm/projects/model";
import { getProjectMetrics, listProjectClients, listProjectPage, PROJECT_PAGE_SIZE } from "@/lib/crm/projects/queries";
import { getTaskPeople } from "@/lib/crm/queries";

export const metadata = { title: "Proyectos" };
const projectsPath = "/leads/proyectos";
const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

function projectsHref(filters: { cliente?: string; estado?: string; responsable?: string }, page = 1) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  if (page > 1) params.set("pagina", String(page));
  return params.size ? `${projectsPath}?${params}` : projectsPath;
}

async function ProjectMetrics() {
  const today = argentinaDay();
  const lastDay = new Date(`${today}T00:00:00Z`);
  lastDay.setUTCDate(lastDay.getUTCDate() + 6);
  const metrics = await getProjectMetrics(today, lastDay.toISOString().slice(0, 10));
  const kpis = [
    { Icon: FolderKanban, label: "Proyectos activos", value: metrics.active },
    { Icon: ListTodo, label: "Tareas abiertas", value: metrics.openTasks },
    { Icon: CalendarClock, label: "Entregas en 7 días", value: metrics.dueSoon },
  ];

  return (
    <dl aria-label="Resumen general de proyectos" className="grid grid-cols-3 divide-x divide-lm-line overflow-hidden rounded-lm-lg border border-lm-line bg-lm-surface/50">
      {kpis.map(({ Icon, label, value }) => (
        <div key={label} className="grid min-w-0 content-start gap-1.5 px-2.5 py-3 sm:px-4 sm:py-4">
          <dt className="flex min-w-0 items-center gap-2 text-xs leading-snug text-lm-ink-2 sm:text-sm">
            <Icon className="hidden size-4 shrink-0 text-lm-signal-text sm:block" aria-hidden />{label}
          </dt>
          <dd className="text-2xl leading-none font-semibold tabular-nums text-lm-ink sm:text-[28px]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function ProjectsPage({ searchParams }: PageProps<"/leads/proyectos">) {
  const [clients, { people, userId }, params] = await Promise.all([
    listProjectClients(), getTaskPeople(), searchParams,
  ]);
  const clientId = clients.find((client) => client.value === first(params.cliente))?.value;
  const status = projectStatuses.find((item) => item === first(params.estado));
  const person = first(params.responsable);
  const assignee = person === "sin-responsable" ? person : people.find(({ id }) => id === person)?.id;
  const parsedPage = Number(first(params.pagina));
  const page = parsedPage > 0 && Number.isSafeInteger(parsedPage) && Number.isSafeInteger(parsedPage * PROJECT_PAGE_SIZE)
    ? parsedPage : 1;
  const scope = { cliente: clientId, responsable: assignee };
  const filters = { ...scope, estado: status };
  const { ready, count, projects } = await listProjectPage({ clientId, status, assignee, page });
  const pages = Math.max(1, Math.ceil(count / PROJECT_PAGE_SIZE));
  if (ready && page > pages) redirect(projectsHref(filters));
  const hasFilters = Boolean(clientId || status || assignee);
  return (
    <>
      <HeaderBar breadcrumb="Gestor de Leads / Proyectos" />
      <div className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-7 sm:px-6 lg:px-8">
        <PageHeading title="Proyectos"
          action={ready && clients.length ? <ProjectEditor people={people} clients={clients} clientId={clientId} /> : undefined} />
        {!ready ? <p role="status" className="text-sm text-lm-ink-2">Proyectos requiere la migración de este entorno.</p> : !clients.length ? (
          <div className="grid justify-items-start gap-3 rounded-lm-md border border-dashed border-lm-line p-4">
            <p className="text-sm text-lm-ink-2">Creá un cliente para registrar su primer proyecto.</p>
            <ButtonLink href="/leads/clientes" className={actionSize}>Ir a Clientes</ButtonLink>
          </div>
        ) : (
          <>
            <Suspense fallback={<div role="status" aria-label="Cargando indicadores" className="h-20 rounded-lm-lg border border-lm-line bg-lm-surface/50 motion-safe:animate-pulse" />}>
              <ProjectMetrics />
            </Suspense>
            <search aria-label="Filtros de proyectos" className="grid min-w-0 gap-3">
              <nav aria-label="Estado de los proyectos" className="flex flex-wrap gap-1.5">
                {(["", ...projectStatuses] as const).map((value) => {
                  const active = (status ?? "") === value;
                  return (
                    <ButtonLink key={value} href={projectsHref({ ...scope, estado: value })} aria-current={active ? "page" : undefined}
                      variant="ghost" className={`${actionSize} border px-2.5 sm:px-3 ${active ? "border-lm-signal/45 bg-lm-signal-soft font-semibold text-lm-signal-text hover:bg-lm-signal-soft" : "border-lm-line"}`}>
                      {value ? projectStatusLabels[value] : "Todos"}
                    </ButtonLink>
                  );
                })}
              </nav>
              <Form key={projectsHref(filters)} action={projectsPath} scroll={false} className="grid grid-cols-2 items-end gap-2.5 sm:flex sm:flex-wrap">
                {status ? <input type="hidden" name="estado" value={status} /> : null}
                <Field label="Cliente" htmlFor="projects-client" className="min-w-0">
                  <CrmPicker id="projects-client" label="Cliente" name="cliente" initial={clientId ?? ""}
                    options={[{ value: "", label: "Todos" }, ...clients]} />
                </Field>
                <Field label="Responsable" htmlFor="projects-person" className="min-w-0">
                  <CrmPicker id="projects-person" label="Responsable" name="responsable" initial={assignee ?? ""}
                    options={[{ value: "", label: "Todos" }, { value: "sin-responsable", label: "Sin responsable" },
                      ...people.map(({ id, label }) => ({ value: id, label: id === userId ? "Mis proyectos" : label }))]} />
                </Field>
                <div className="col-span-2 flex flex-wrap gap-2">
                  <Button className={actionSize} type="submit">Filtrar</Button>
                  {hasFilters ? <ButtonLink href={projectsPath} variant="ghost" className={actionSize}>Limpiar filtros</ButtonLink> : null}
                </div>
              </Form>
            </search>
            <ProjectList projects={projects} people={people} empty={hasFilters ? "No hay proyectos con estos filtros." : "Todavía no hay proyectos. Creá el primero para organizar sus entregas."} />
            {pages > 1 ? (
              <nav aria-label="Páginas de proyectos" className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm tabular-nums text-lm-ink-2">Página {page} de {pages}</span>
                <div className="flex gap-2">
                  {page > 1 ? <ButtonLink href={projectsHref(filters, page - 1)} className={actionSize}>Anterior</ButtonLink> : null}
                  {page < pages ? <ButtonLink href={projectsHref(filters, page + 1)} className={actionSize}>Siguiente</ButtonLink> : null}
                </div>
              </nav>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
