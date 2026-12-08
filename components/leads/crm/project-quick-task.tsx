"use client";

import { Plus } from "lucide-react";
import { useId, useRef, useState, useTransition } from "react";
import { actionSize, controlSize } from "@/components/leads/crm/styles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { saveCrmTask, type CrmResult } from "@/lib/crm/actions";
import type { ProjectOption } from "@/lib/crm/model";

export function ProjectQuickTask({ project, userId }: { project: ProjectOption; userId: string }) {
  const id = useId();
  const busy = useRef(false);
  const [title, setTitle] = useState("");
  const [result, setResult] = useState<CrmResult | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="grid gap-2">
      <form aria-label="Carga rápida de tarea" className="flex min-w-0 flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim() || busy.current) return;
          const form = new FormData(event.currentTarget);
          busy.current = true;
          setResult(null);
          start(async () => {
            try {
              const response = await saveCrmTask(null, form);
              setResult(response);
              if (response.ok) setTitle("");
            } catch {
              setResult({ ok: false, message: "No se pudo confirmar la creación. Revisá la lista antes de reintentar." });
            } finally {
              busy.current = false;
            }
          });
        }}>
        <input type="hidden" name="id" value="" />
        <input type="hidden" name="description" value="" />
        <input type="hidden" name="due" value="" />
        <input type="hidden" name="priority" value="normal" />
        <input type="hidden" name="origin" value="" />
        <input type="hidden" name="assignees" value={userId} />
        <input type="hidden" name="client_id" value={project.clientId} />
        <input type="hidden" name="project_id" value={project.id} />
        <label className="sr-only" htmlFor={id}>Título de la tarea</label>
        <Input id={id} name="title" className={`${controlSize} min-w-36 flex-1`} placeholder="Escribí una tarea…"
          required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} readOnly={pending} />
        <Button type="submit" variant="primary" className={actionSize} disabled={pending || !title.trim()}>
          <Plus size={16} aria-hidden />{pending ? "Agregando…" : "Agregar tarea"}
        </Button>
      </form>
      {result ? <p role={result.ok ? "status" : "alert"} className={`text-sm ${result.ok ? "text-lm-success" : "text-lm-danger"}`}>{result.message}</p> : null}
    </div>
  );
}
