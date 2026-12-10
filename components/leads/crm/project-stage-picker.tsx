"use client";

import { useOptimistic, useState, useTransition } from "react";
import type { CrmResult } from "@/lib/crm/actions";
import { setCrmProjectStage } from "@/lib/crm/projects/actions";
import type { ProjectStage } from "@/lib/crm/projects/model";
import { cn } from "@/lib/utils";

export function ProjectStagePicker({ projectId, editVersion, currentStageId, stages }: {
  projectId: string;
  editVersion: string;
  currentStageId: string | null;
  stages: ProjectStage[];
}) {
  const [pending, startTransition] = useTransition();
  const [optimisticStage, setOptimisticStage] = useOptimistic(currentStageId);
  const [result, setResult] = useState<CrmResult | null>(null);

  function selectStage(stageId: string) {
    if (pending || stageId === optimisticStage) return;
    setResult(null);
    startTransition(async () => {
      setOptimisticStage(stageId);
      try {
        setResult(await setCrmProjectStage({ projectId, stageId, editVersion }));
      } catch {
        setResult({ ok: false, message: "No se pudo actualizar la etapa. Probá de nuevo." });
      }
    });
  }

  return (
    <>
      <ol className="flex flex-wrap gap-2">
        {stages.map((stage, index) => {
          const current = stage.id === optimisticStage;
          return (
            <li key={stage.id} className="min-w-0">
              <button type="button" aria-current={current ? "step" : undefined} aria-disabled={current || pending}
                className={cn(
                  "flex min-h-11 items-center rounded-lm-md border px-3 py-2 text-left text-sm wrap-anywhere transition-colors focus-visible:lm-focus sm:min-h-9",
                  current
                    ? "border-lm-signal bg-lm-signal-soft font-medium text-lm-signal-text"
                    : "border-lm-line text-lm-ink-2",
                  !current && !pending && "cursor-pointer hover:border-lm-signal hover:bg-lm-ink/5 hover:text-lm-ink",
                )}
                onClick={() => selectStage(stage.id)}>
                <span>{index + 1}. {stage.name}{current ? <span aria-hidden> (actual)</span> : null}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p role="status" className="text-xs text-lm-ink-2 empty:sr-only">
        {pending ? "Guardando etapa…" : result?.ok ? result.message : ""}
      </p>
      {!pending && result && !result.ok ? <p role="alert" className="text-sm text-lm-danger">{result.message}</p> : null}
    </>
  );
}
