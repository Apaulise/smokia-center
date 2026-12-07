import { z } from "zod";
import type { PersonOption } from "@/lib/crm/model";

export const maxMilestones = 12;
export const maxTasksPerMilestone = 10;
export const maxBriefTasks = 50;

const line = (max: number) => z.string().trim().max(max);
const date = z.iso.date().nullable();
const owner = z.uuid().nullable();
const generatedTask = z.object({
  title: line(160),
  description: line(2400),
  dueOn: date,
  suggestedOwner: line(160),
});
const task = generatedTask.extend({ assigneeId: owner });
const milestoneFields = { name: line(120), dueOn: date, acceptance: line(1500) };
const briefFields = {
  name: line(160),
  problem: line(2500),
  scope: line(2500),
  assumptions: line(2500),
  questions: line(2500),
  acceptance: line(2500),
  startsOn: date,
  dueOn: date,
};
const hasValidDates = ({ startsOn, dueOn }: { startsOn: string | null; dueOn: string | null }) =>
  !startsOn || !dueOn || startsOn <= dueOn;
const hasValidTaskCount = ({ milestones }: { milestones: { tasks: unknown[] }[] }) =>
  milestones.reduce((sum, stage) => sum + stage.tasks.length, 0) <= maxBriefTasks;

export const generatedProjectBrief = z.object({
  ...briefFields,
  milestones: z.array(z.object({ ...milestoneFields, tasks: z.array(generatedTask).max(maxTasksPerMilestone) })).max(maxMilestones),
}).refine(hasValidDates).refine(hasValidTaskCount);

const briefObject = z.object({
  ...briefFields,
  assigneeIds: z.array(z.uuid()).max(30),
  milestones: z.array(z.object({ ...milestoneFields, tasks: z.array(task).max(maxTasksPerMilestone) })).max(maxMilestones),
});
export const projectBrief = briefObject
  .refine(hasValidDates, "La fecha de entrega del proyecto tiene que ser igual o posterior al inicio.")
  .refine(hasValidTaskCount, "Dejá hasta 50 tareas en el brief.");

export const confirmedProjectBrief = projectBrief
  .refine(({ name, problem, scope, acceptance }) => Boolean(name && problem && scope && acceptance),
    "Completá el nombre, el problema, el alcance y los criterios de aceptación.")
  .refine(({ milestones }) => milestones.length > 0 && milestones.every(({ name }) => name.length > 0),
    "Agregá al menos una etapa y completá el nombre de cada etapa.")
  .refine(({ milestones }) => {
    const tasks = milestones.flatMap((milestone) => milestone.tasks);
    return tasks.length > 0 && tasks.every(({ title }) => title.length > 0);
  }, "Agregá al menos una tarea y completá el título de cada tarea.");

export type ProjectBrief = z.infer<typeof projectBrief>;
export type BriefMilestone = ProjectBrief["milestones"][number];
export type BriefTask = BriefMilestone["tasks"][number];

export function blankProjectBrief(): ProjectBrief {
  return {
    name: "", problem: "", scope: "", assumptions: "", questions: "", acceptance: "",
    startsOn: null, dueOn: null, assigneeIds: [], milestones: [],
  };
}

export function resolveSuggestedAssignees(brief: z.infer<typeof generatedProjectBrief>, people: PersonOption[]): ProjectBrief {
  const normalize = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "")
    .trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
  const directory = people.map(({ id, label }) => ({ id, name: normalize(label) }));
  return {
    ...brief,
    assigneeIds: [],
    milestones: brief.milestones.map((stage) => ({
      ...stage,
      tasks: stage.tasks.map((item) => {
        const owner = normalize(item.suggestedOwner);
        const matches = owner ? new Set(directory.filter(({ name }) => name === owner).map(({ id }) => id)) : new Set<string>();
        return { ...item, assigneeId: matches.size === 1 ? [...matches][0] : null };
      }),
    })),
  };
}
