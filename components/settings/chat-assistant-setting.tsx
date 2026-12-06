"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { setChatAssistant } from "@/lib/chats/assistant-actions";

export function ChatAssistantSetting({ accountId, enabled }: { accountId: string; enabled: boolean }) {
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant={enabled ? "secondary" : "primary"} disabled={pending} onClick={() => {
        setFeedback(null);
        startTransition(async () => {
          try {
            setFeedback(await setChatAssistant(accountId, !enabled));
          } catch {
            setFeedback({ ok: false, message: "No se pudo guardar la configuración." });
          }
        });
      }}>
        {pending ? "Guardando…" : enabled ? "Pausar asistente" : "Activar asistente"}
      </Button>
      {feedback ? (
        <p role={feedback.ok ? "status" : "alert"} className={feedback.ok ? "text-sm text-lm-success" : "text-sm text-lm-danger"}>{feedback.message}</p>
      ) : null}
    </div>
  );
}
