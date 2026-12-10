"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { linkMeetingNoteToCall } from "@/lib/fathom/actions";
import { callLabel, type ContextCall } from "@/lib/fathom/model";
import { CrmPicker } from "./picker";

export function LinkMeetingNote({ noteId, title, appointmentId, calls }: {
  noteId: string;
  title: string;
  appointmentId: string | null;
  calls: ContextCall[];
}) {
  const [open, setOpen] = useState(false);
  const [callId, setCallId] = useState(appointmentId ?? "");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const label = appointmentId ? "Cambiar llamada" : "Vincular a llamada";

  return (
    <>
      <Button type="button" variant="ghost" onClick={() => {
        setCallId(appointmentId ?? "");
        setError("");
        setNotice("");
        setOpen(true);
      }}>{label}</Button>
      {notice ? <span role="status" className="self-center text-xs text-lm-success">{notice}</span> : null}
      <Dialog open={open} title={label} description={title} onClose={() => { if (!pending) setOpen(false); }}>
        <form className="grid gap-4" onSubmit={(event) => {
          event.preventDefault();
          if (pending || (callId || null) === appointmentId) return;
          setError("");
          startTransition(async () => {
            try {
              const result = await linkMeetingNoteToCall({ noteId, appointmentId: callId || null, expected: appointmentId });
              if (!result.ok) return setError(result.message);
              setNotice(result.message);
              setOpen(false);
            } catch {
              setError("No se pudo guardar el vínculo. Probá de nuevo.");
            }
          });
        }}>
          <CrmPicker label="Llamada" value={callId} onChange={setCallId} disabled={pending} options={[
            { value: "", label: "Sin vincular a una llamada" },
            ...calls.map((call) => ({ value: call.id, label: callLabel(call) })),
          ]} />
          {error ? <p role="alert" className="text-sm text-lm-danger">{error}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={pending || (callId || null) === appointmentId}>
              {pending ? "Guardando…" : "Guardar vínculo"}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
