import assert from "node:assert/strict";
import test from "node:test";
import {
  blankProjectBrief,
  confirmedProjectBrief,
  generatedProjectBrief,
  projectBrief,
  resolveSuggestedAssignees,
} from "../lib/fathom/project-brief.ts";

const alex = "00000000-0000-4000-8000-000000000001";
const generated = {
  ...blankProjectBrief(),
  name: "Portal de operaciones",
  problem: "Las solicitudes se pierden en el correo.",
  scope: "Centralizar los pedidos del equipo de operaciones.",
  acceptance: "Encontrar cada pedido por número.",
  milestones: [{
    name: "Piloto", dueOn: "2027-01-15", acceptance: "Validar tres pedidos", tasks: [
      { title: "Cargar pedidos piloto", description: "", dueOn: null, suggestedOwner: "Álex Pérez" },
      { title: "Revisar los resultados", description: "", dueOn: null, suggestedOwner: "Sam" },
    ],
  }],
};

test("preserves an unfinished draft and requires the confirmed brief to be ready", () => {
  assert.ok(projectBrief.safeParse(blankProjectBrief()).success);
  assert.equal(confirmedProjectBrief.safeParse(blankProjectBrief()).success, false);
  const parsed = generatedProjectBrief.parse(generated);
  const brief = resolveSuggestedAssignees(parsed, [
    { id: alex, label: "Alex Pérez" },
    { id: "00000000-0000-4000-8000-000000000002", label: "Sam" },
    { id: "00000000-0000-4000-8000-000000000003", label: "SAM" },
  ]);
  assert.equal(brief.milestones[0].tasks[0].assigneeId, alex);
  assert.equal(brief.milestones[0].tasks[1].assigneeId, null);
  assert.equal(brief.milestones[0].tasks[1].suggestedOwner, "Sam");
  assert.ok(confirmedProjectBrief.safeParse(brief).success);
});

test("rejects impossible dates and caps the number of tasks across stages", () => {
  assert.equal(projectBrief.safeParse({ ...blankProjectBrief(), dueOn: "2026-02-30" }).success, false);
  const parsed = resolveSuggestedAssignees(generatedProjectBrief.parse(generated), []);
  assert.equal(confirmedProjectBrief.safeParse({ ...parsed, startsOn: "2027-01-16", dueOn: "2027-01-15" }).success, false);
  const stage = parsed.milestones[0];
  const milestones = Array.from({ length: 6 }, () => ({ ...stage, tasks: Array(10).fill(stage.tasks[0]) }));
  assert.equal(projectBrief.safeParse({ ...parsed, milestones }).success, false);
});
