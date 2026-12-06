"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { CHAT_PILOT_REVIEW_PATH, type PilotDecision, type PilotIntent, type PilotReview } from "@/lib/chats/pilot";
import type { PilotFeedback } from "@/lib/chats/pilot-training";

const inputClass = "min-h-10 w-full rounded-lm-sm border border-lm-line bg-lm-surface px-2.5 py-1.5 text-base text-lm-ink focus-visible:lm-focus sm:text-sm";

export function PilotTrainingPanel({ id, revision, review, saved, fallback, onSaved }: {
  id: string;
  revision: string;
  review: PilotReview | null;
  saved?: PilotFeedback;
  fallback: { intent: PilotIntent; agenda: boolean; decision: PilotDecision; draft: string };
  onSaved: (record: PilotFeedback) => void;
}) {
  const [pending, submit] = useTransition();
  const [message, setMessage] = useState("");

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setMessage("");
    submit(async () => {
      try {
        const response = await fetch(CHAT_PILOT_REVIEW_PATH, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id, revision,
            feedback: {
              verdict: fields.get("verdict"),
              intent: fields.get("intent") || null,
              agenda: fields.has("agenda"),
              decision: fields.get("decision"),
              note: fields.get("note"),
              draft: fields.get("draft"),
              criterion: fields.get("criterion"),
            },
          }),
        });
        const data = await response.json() as { feedback?: PilotFeedback; message?: string };
        if (!response.ok || !data.feedback) return setMessage(data.message ?? "No se pudo guardar.");
        onSaved(data.feedback);
      } catch {
        setMessage("Se cortó la conexión al guardar el entrenamiento.");
      }
    });
  }

  return (
    <details className="rounded-lm-sm border border-lm-line bg-lm-surface">
      <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold">
        {saved ? "Entrenamiento guardado" : "Revisar y entrenar al agente"}
      </summary>
      <form onSubmit={save} className="grid gap-3 border-t border-lm-line p-3 text-sm">
        <p className="text-xs text-lm-ink-2">Validá la lectura del chat y guardá un ejemplo para el piloto local.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="grid gap-1">Evaluación
            <select name="verdict" className={inputClass} defaultValue={saved?.verdict ?? (review ? "approved" : "corrected")}>
              {review || saved?.verdict === "approved" ? <option value="approved">Aprobada</option> : null}
              <option value="corrected">Corregida</option>
            </select>
          </label>
          <label className="grid gap-1">Intención
            <select name="intent" className={inputClass} defaultValue={(saved ? saved.intent : fallback.intent) ?? ""}>
              <option value="">Sin clasificar</option><option value="negocio">Negocio</option><option value="curioso">Curioso</option>
            </select>
          </label>
          <label className="grid gap-1">Próximo paso
            <select name="decision" className={inputClass} defaultValue={saved?.decision ?? fallback.decision}>
              <option value="reply">Responder</option><option value="review">Revisar contexto</option><option value="follow_up">Dar seguimiento</option><option value="wait">Esperar</option><option value="close">Cerrar</option>
            </select>
          </label>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" name="agenda" defaultChecked={saved?.agenda ?? fallback.agenda} /> Quiere coordinar una llamada</label>
        <label className="grid gap-1">Qué entendiste o qué faltó
          <textarea name="note" className={inputClass} rows={2} maxLength={400} defaultValue={saved?.note ?? review?.reason ?? ""} />
        </label>
        <label className="grid gap-1">Respuesta que usarías
          <textarea name="draft" className={inputClass} rows={2} maxLength={520} defaultValue={saved?.draft ?? fallback.draft} />
        </label>
        <label className="grid gap-1">Criterio reutilizable <span className="text-xs text-lm-ink-2">Una regla para casos parecidos, sin nombres ni datos del contacto.</span>
          <textarea name="criterion" className={inputClass} rows={2} maxLength={260} defaultValue={saved?.criterion ?? ""} placeholder="Si falta saber qué recurso pidió, preguntá cuál quiere." />
        </label>
        <Button type="submit" variant="primary" className="w-fit" disabled={pending}>{pending ? "Guardando…" : "Guardar entrenamiento"}</Button>
        {message ? <p role="alert" className="text-lm-danger">{message}</p> : null}
      </form>
    </details>
  );
}
