"use client";

import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/field";
import { decideLeadOpening, queueLeadOpening } from "@/lib/leads/outreach/actions";
import type { OutreachRow } from "@/lib/leads/outreach/db";
import { SHORT_MESSAGE_MAX_LENGTH } from "@/lib/leads/message-limits";

const labels = { pending: "Para revisar", approved: "Aprobado", sent: "Envío registrado" };
const control = "min-h-11";

export function OutreachCard({ row, listId }: { row: OutreachRow; listId: string }) {
  const id = useId();
  const [body, setBody] = useState(row.body ?? "");
  const [confirmation, setConfirmation] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const leadId = row.lead_id;
  const state = row.state;
  const editable = row.eligible && state === "pending";

  function queue() {
    setFeedback(null);
    start(async () => setFeedback(await queueLeadOpening({ leadId, listId })));
  }

  function decide(action: "save" | "approve" | "reopen" | "sent") {
    const { draft_id, revision } = row;
    if (!draft_id || revision === null) return;
    setFeedback(null);
    start(async () => {
      const result = await decideLeadOpening({
        leadId, listId, draftId: draft_id, revision, action,
        ...(action === "save" || action === "approve" ? { body } : {}),
      });
      setFeedback(result);
      if (action === "sent") setConfirmation(false);
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(body);
      setFeedback({ ok: true, message: "Mensaje copiado." });
    } catch {
      setFeedback({ ok: false, message: "Seleccioná y copiá el texto del mensaje." });
    }
  }

  return (
    <li className="grid min-w-0 gap-3 rounded-lm-md border border-lm-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0 wrap-anywhere font-semibold text-lm-ink">
          <Link href={`/leads/${leadId}`} className="hover:underline">{row.lead_name}</Link>
        </h2>
        <span className="text-sm text-lm-ink-2">{state ? labels[state] : "Sin borrador"}</span>
      </div>

      {state && (
        <Field label="Mensaje sugerido de WhatsApp" htmlFor={id}>
          <Textarea id={id} value={body} onChange={(event) => setBody(event.target.value)} rows={3}
            maxLength={SHORT_MESSAGE_MAX_LENGTH} readOnly={!editable} />
        </Field>
      )}
      {!row.eligible && state !== "sent" && (
        <p className="text-sm text-lm-ink-2">El lead ya no está disponible para un primer contacto.</p>
      )}
      {row.eligible && (
        <div className="flex flex-wrap gap-2">
          {!state && <Button type="button" className={control} disabled={pending} onClick={queue}>
            {pending ? "Generando…" : "Generar borrador"}
          </Button>}
          {state === "pending" && <>
            <Button type="button" className={control} disabled={pending || !body.trim() || body === row.body}
              onClick={() => decide("save")}>Guardar edición</Button>
            <Button type="button" className={control} disabled={pending || !body.trim()} variant="primary"
              onClick={() => decide("approve")}>Aprobar</Button>
          </>}
          {state === "approved" && <>
            <Button type="button" className={control} disabled={pending} onClick={copy}>Copiar mensaje</Button>
            <Button type="button" className={control} disabled={pending} variant="ghost" onClick={() => decide("reopen")}>
              Volver a revisión
            </Button>
            <Button type="button" className={control} disabled={pending} onClick={() => setConfirmation(true)}>Ya lo envié</Button>
          </>}
        </div>
      )}
      {feedback && <p role={feedback.ok ? "status" : "alert"} className={feedback.ok ? "text-sm text-lm-ink-2" : "text-sm text-lm-danger"}>{feedback.message}</p>}
      <Dialog open={confirmation} title="Registrar envío manual" description={`Confirmá si ya enviaste el mensaje aprobado a ${row.lead_name} desde WhatsApp.`}
        onClose={() => { if (!pending) setConfirmation(false); }}>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" className={control} variant="ghost" disabled={pending} onClick={() => setConfirmation(false)}>Cancelar</Button>
          <Button type="button" className={control} variant="primary" disabled={pending} onClick={() => decide("sent")}>
            {pending ? "Registrando…" : "Registrar envío"}
          </Button>
        </div>
      </Dialog>
    </li>
  );
}
