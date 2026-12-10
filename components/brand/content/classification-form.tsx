"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { editorialStageLabels, editorialStages, type ContentClassification } from "@/lib/brand/content-analytics";
import { savePostClassification } from "@/lib/brand/content-analytics-actions";

export function ClassificationForm({ id, video, classification }: {
  id: string;
  video: boolean;
  classification: ContentClassification;
}) {
  const [state, action, pending] = useActionState(savePostClassification, null);
  const [previousResult, setPreviousResult] = useState(state);
  const [stage, setStage] = useState<string>(classification.editorial_stage ?? "");
  const [face, setFace] = useState(classification.face_visible === null ? "" : classification.face_visible ? "yes" : "no");

  return (
    <form action={action} onChange={() => setPreviousResult(state)} className="grid items-start gap-3 sm:grid-cols-2 sm:items-end">
      <input type="hidden" name="id" value={id} />
      <Field label="Etapa del embudo" htmlFor="post-editorial-stage">
        <Select id="post-editorial-stage" name="stage" value={stage} onChange={(event) => setStage(event.currentTarget.value)} className="min-h-11" disabled={pending}>
          <option value="">Sin clasificar</option>
          {editorialStages.map((stage) => <option key={stage} value={stage}>{editorialStageLabels[stage]}</option>)}
        </Select>
      </Field>
      {video ? (
        <Field label="¿Mostrás tu cara en el video?" htmlFor="post-face-visible">
          <Select id="post-face-visible" name="face" value={face} onChange={(event) => setFace(event.currentTarget.value)} className="min-h-11" disabled={pending}>
            <option value="">Sin clasificar</option>
            <option value="yes">Sí, con cara</option>
            <option value="no">No, sin cara</option>
          </Select>
        </Field>
      ) : null}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-full">
        <Button type="submit" className="min-h-11" disabled={pending}>{pending ? "Guardando…" : "Guardar clasificación"}</Button>
        {state && state !== previousResult ? <span role={state.ok ? "status" : "alert"} className={state.ok ? "text-xs text-lm-success" : "text-xs text-lm-danger"}>{state.message}</span> : null}
      </div>
    </form>
  );
}