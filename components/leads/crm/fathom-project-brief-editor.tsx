"use client";

import { ClipboardList, Plus, Trash2 } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { PersonOption } from "@/lib/crm/model";
import { draftFathomProjectBrief, saveFathomProjectBrief } from "@/lib/fathom/project-brief-actions";
import {
  blankProjectBrief, confirmedProjectBrief, maxBriefTasks, maxMilestones, maxTasksPerMilestone,
  type BriefMilestone, type BriefTask, type ProjectBrief,
} from "@/lib/fathom/project-brief";
import type { SavedProjectBrief } from "@/lib/fathom/project-brief-queries";
import { CrmPicker } from "./picker";
import { actionSize, controlSize } from "./styles";

const textFields = [
  ["problem", "Problema"],
  ["scope", "Alcance"],
  ["assumptions", "Supuestos"],
  ["questions", "Preguntas abiertas"],
  ["acceptance", "Criterios de aceptación"],
] as const;

function DueDateField({ label, value, onChange }: {
  label: string; value: string | null; onChange: (value: string | null) => void;
}) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id}>
      <Input className={controlSize} id={id} type="date" value={value ?? ""}
        onChange={(event) => onChange(event.currentTarget.value || null)} />
    </Field>
  );
}

function BriefTaskFields({ index, task, people, onChange, onRemove }: {
  index: number; task: BriefTask; people: PersonOption[]; onChange: (task: BriefTask) => void; onRemove: () => void;
}) {
  const id = useId();
  return (
    <fieldset className="grid min-w-0 gap-3 rounded-lm-md border border-lm-line p-3">
      <legend className="px-1 text-sm font-medium text-lm-ink">Tarea {index + 1}</legend>
      <div className="flex items-end gap-2 [&>*:first-child]:min-w-0 [&>*:first-child]:flex-1">
        <Field label="Título de la tarea" htmlFor={`${id}-title`}>
          <Input className={controlSize} id={`${id}-title`} value={task.title} maxLength={160}
            onChange={(event) => onChange({ ...task, title: event.currentTarget.value })} />
        </Field>
        <Button type="button" variant="ghost" className={actionSize} aria-label={`Quitar tarea ${index + 1}`} onClick={onRemove}>
          <Trash2 size={15} aria-hidden />
        </Button>
      </div>
      <Field label="Descripción de la tarea" htmlFor={`${id}-description`}>
        <Textarea className="text-base sm:text-sm" id={`${id}-description`} value={task.description} maxLength={2400}
          onChange={(event) => onChange({ ...task, description: event.currentTarget.value })} />
      </Field>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Field label="Responsable" htmlFor={`${id}-owner`}
          hint={task.suggestedOwner ? `En la minuta figura ${task.suggestedOwner}` : undefined}>
          <Select className={controlSize} id={`${id}-owner`} value={task.assigneeId ?? ""}
            onChange={(event) => onChange({ ...task, assigneeId: event.currentTarget.value || null })}>
            <option value="">Sin responsable</option>
            {task.assigneeId && !people.some(({ id }) => id === task.assigneeId)
              ? <option value={task.assigneeId}>Fuera del equipo</option> : null}
            {people.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </Select>
        </Field>
        <DueDateField label="Vencimiento de la tarea" value={task.dueOn} onChange={(dueOn) => onChange({ ...task, dueOn })} />
      </div>
    </fieldset>
  );
}

function MilestoneEditor({ index, milestone, taskCount, people, onChange, onRemove }: {
  index: number; milestone: BriefMilestone; taskCount: number; people: PersonOption[];
  onChange: (milestone: BriefMilestone) => void; onRemove: () => void;
}) {
  const id = useId();
  return (
    <fieldset className="grid min-w-0 gap-3 rounded-lm-lg border border-lm-line p-3">
      <legend className="px-1 font-semibold text-lm-ink">Etapa {index + 1}</legend>
      <div className="flex items-end gap-2 [&>*:first-child]:min-w-0 [&>*:first-child]:flex-1">
        <Field label="Nombre del hito" htmlFor={`${id}-name`}>
          <Input className={controlSize} id={`${id}-name`} value={milestone.name} maxLength={120}
            onChange={(event) => onChange({ ...milestone, name: event.currentTarget.value })} />
        </Field>
        <Button type="button" variant="ghost" className={actionSize} aria-label={`Quitar etapa ${index + 1}`} onClick={onRemove}>
          <Trash2 size={15} aria-hidden />
        </Button>
      </div>
      <DueDateField label="Fecha del hito" value={milestone.dueOn} onChange={(dueOn) => onChange({ ...milestone, dueOn })} />
      <Field label="Criterios de aceptación del hito" htmlFor={`${id}-acceptance`}>
        <Textarea className="text-base sm:text-sm" id={`${id}-acceptance`} value={milestone.acceptance} maxLength={1500}
          onChange={(event) => onChange({ ...milestone, acceptance: event.currentTarget.value })} />
      </Field>
      {milestone.tasks.map((task, taskIndex) => (
        <BriefTaskFields key={taskIndex} index={taskIndex} task={task} people={people}
          onChange={(updated) => onChange({ ...milestone, tasks: milestone.tasks.map((item, i) => i === taskIndex ? updated : item) })}
          onRemove={() => onChange({ ...milestone, tasks: milestone.tasks.filter((_, i) => i !== taskIndex) })} />
      ))}
      <Button type="button" variant="ghost" className={`w-fit ${actionSize}`}
        disabled={milestone.tasks.length >= maxTasksPerMilestone || taskCount >= maxBriefTasks}
        onClick={() => onChange({ ...milestone, tasks: [...milestone.tasks, {
          title: "", description: "", dueOn: null, suggestedOwner: "", assigneeId: null,
        }] })}>
        <Plus size={16} aria-hidden /> Agregar tarea
      </Button>
    </fieldset>
  );
}

export function FathomProjectBriefEditor({ noteId, meetingTitle, initial, canConfirm, people, conversionHref }: {
  noteId: string; meetingTitle: string; initial?: SavedProjectBrief; canConfirm: boolean;
  people: PersonOption[]; conversionHref?: string;
}) {
  const id = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [phase, setPhase] = useState<"edit" | "confirm">("edit");
  const [draft, setDraft] = useState<ProjectBrief | null>(initial?.brief ?? null);
  const [version, setVersion] = useState(initial?.version ?? null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [working, setWorking] = useState("");
  const projectId = createdId ?? initial?.projectId;
  const taskCount = draft?.milestones.reduce((total, milestone) => total + milestone.tasks.length, 0) ?? 0;

  function run(operation: "generate" | "save" | "confirm") {
    setError("");
    setNotice("");
    setStale(false);
    setWorking(operation === "generate" ? "Generando el brief…" : operation === "confirm" ? "Creando proyecto y tareas…" : "Guardando el borrador…");
    startTransition(async () => {
      try {
        const result = operation === "generate"
          ? await draftFathomProjectBrief(noteId)
          : await saveFathomProjectBrief({ noteId, version, brief: draft, confirm: operation === "confirm" });
        if (!result.ok) {
          setError(result.message);
          setStale("stale" in result && result.stale === true);
          return;
        }
        setDraft(result.brief);
        setVersion(result.version);
        if (result.projectId) {
          setCreatedId(result.projectId);
          setOpen(false);
        } else if (operation === "save") {
          setNotice("Borrador guardado.");
        }
      } catch {
        setError("No se pudo completar la operación. Probá de nuevo.");
      }
    });
  }

  if (projectId) return <ButtonLink className={actionSize} href={`/leads/proyectos/${projectId}`}>Ver proyecto</ButtonLink>;

  return (
    <>
      <Button type="button" className={actionSize} onClick={() => { setPhase("edit"); setOpen(true); }}>
        <ClipboardList size={16} aria-hidden /> {version || initial ? "Revisar brief de proyecto" : "Preparar brief de proyecto"}
      </Button>
      <Dialog open={open} onClose={() => { if (!pending) setOpen(false); }} className="max-w-3xl"
        title={phase === "confirm" ? "Confirmar proyecto" : "Brief de proyecto"} description={meetingTitle}>
        <div className="grid min-w-0 gap-4">
          {phase === "confirm" && draft ? (
            <p className="text-sm wrap-anywhere text-lm-ink-2">
              Se creará «{draft.name}» con {draft.milestones.length} {draft.milestones.length === 1 ? "etapa" : "etapas"} y {taskCount} {taskCount === 1 ? "tarea" : "tareas"}.
              El proyecto y sus tareas quedarán en revisión.
            </p>
          ) : draft ? (
            <fieldset className="grid min-w-0 gap-4" disabled={pending}>
              <legend className="mb-3 text-sm text-lm-ink-2">Revisá los compromisos y completá los datos antes de confirmar.</legend>
              <Field label="Nombre del proyecto" htmlFor={`${id}-name`}>
                <Input className={controlSize} id={`${id}-name`} maxLength={160} value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })} />
              </Field>
              {textFields.map(([key, label]) => (
                <Field key={key} label={label} htmlFor={`${id}-${key}`}>
                  <Textarea className="text-base sm:text-sm" id={`${id}-${key}`} maxLength={2500} value={draft[key]}
                    onChange={(event) => setDraft({ ...draft, [key]: event.currentTarget.value })} />
                </Field>
              ))}
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <DueDateField label="Inicio del proyecto" value={draft.startsOn} onChange={(startsOn) => setDraft({ ...draft, startsOn })} />
                <DueDateField label="Entrega del proyecto" value={draft.dueOn} onChange={(dueOn) => setDraft({ ...draft, dueOn })} />
              </div>
              <Field label="Responsables del proyecto" htmlFor={`${id}-assignees`}>
                <CrmPicker multiple label="Responsables del proyecto" id={`${id}-assignees`} value={draft.assigneeIds}
                  onChange={(assigneeIds) => setDraft({ ...draft, assigneeIds })} placeholder="Sin responsables"
                  options={[
                    ...people.map(({ id, label }) => ({ value: id, label })),
                    ...draft.assigneeIds.filter((id) => !people.some((person) => person.id === id))
                      .map((id) => ({ value: id, label: "Fuera del equipo" })),
                  ]} />
              </Field>
              {draft.milestones.map((milestone, index) => (
                <MilestoneEditor key={index} index={index} milestone={milestone} people={people} taskCount={taskCount}
                  onChange={(updated) => setDraft({ ...draft, milestones: draft.milestones.map((item, i) => i === index ? updated : item) })}
                  onRemove={() => setDraft({ ...draft, milestones: draft.milestones.filter((_, i) => i !== index) })} />
              ))}
              <Button type="button" className={`w-fit ${actionSize}`} variant="ghost" disabled={draft.milestones.length >= maxMilestones}
                onClick={() => setDraft({ ...draft, milestones: [...draft.milestones, { name: "", dueOn: null, acceptance: "", tasks: [] }] })}>
                <Plus size={16} aria-hidden /> Agregar etapa
              </Button>
            </fieldset>
          ) : (
            <p className="text-sm text-lm-ink-2">Huawei Cloud MaaS puede preparar un borrador con el resumen y los próximos pasos de esta minuta.</p>
          )}
          {draft && !canConfirm ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lm-md border border-lm-line p-3">
              <p className="text-sm text-lm-ink-2">Guardá el borrador. Para crear el proyecto, marcá el lead como ganado y creá su ficha de cliente.</p>
              {conversionHref ? <ButtonLink href={conversionHref} variant="ghost" className={actionSize} onClick={() => setOpen(false)}>Ir al estado del lead</ButtonLink> : null}
            </div>
          ) : null}
          {pending || notice ? <p role="status" className="text-sm text-lm-ink-2">{pending ? working : notice}</p> : null}
          {error ? <p role="alert" className="text-sm text-lm-danger">{error}</p> : null}
          {stale ? <Button type="button" variant="ghost" className={`w-fit ${actionSize}`} onClick={() => {
            setOpen(false);
            setDraft(null);
            setVersion(null);
            setError("");
            setStale(false);
            router.refresh();
          }}>Actualizar ficha</Button> : null}
          <div className="flex flex-wrap justify-end gap-2">
            {!draft ? (
              <>
                <Button type="button" className={actionSize} disabled={pending} onClick={() => {
                  setError("");
                  setDraft(initial?.brief ?? blankProjectBrief());
                  setVersion(initial?.version ?? null);
                }}>{initial ? "Abrir borrador" : "Completar manualmente"}</Button>
                {!initial ? <Button type="button" className={actionSize} variant="primary" disabled={pending}
                  onClick={() => run("generate")}>Generar con IA</Button> : null}
              </>
            ) : phase === "confirm" ? (
              <>
                <Button type="button" className={actionSize} variant="ghost" disabled={pending}
                  onClick={() => { setError(""); setPhase("edit"); }}>Volver al brief</Button>
                <Button type="button" className={actionSize} variant="primary" disabled={pending || stale}
                  onClick={() => run("confirm")}>Confirmar y crear proyecto</Button>
              </>
            ) : (
              <>
                <Button type="button" className={actionSize} variant={canConfirm ? "secondary" : "primary"} disabled={pending || stale}
                  onClick={() => run("save")}>Guardar borrador</Button>
                {canConfirm ? <Button type="button" className={actionSize} variant="primary" disabled={pending || stale} onClick={() => {
                  const result = confirmedProjectBrief.safeParse(draft);
                  if (!result.success) return setError(result.error.issues[0]?.message ?? "Revisá los datos del brief.");
                  setError("");
                  setNotice("");
                  setPhase("confirm");
                }}>Revisar y crear proyecto</Button> : null}
              </>
            )}
          </div>
        </div>
      </Dialog>
    </>
  );
}
