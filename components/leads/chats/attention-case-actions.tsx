"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { changeAttention } from "@/lib/chats/attention-actions";
import type { AttentionChange } from "@/lib/chats/attention-case";

export function AttentionCaseActions({ id, chatId, hasDraft, status }: {
  id: string; chatId: string; hasDraft: boolean; status: "mine" | "free" | "assigned" | "resolved";
}) {
  const [optimistic, setOptimistic] = useOptimistic(status);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  function change(intent: AttentionChange) {
    setError("");
    startTransition(async () => {
      setOptimistic(intent === "take" ? "mine" : intent === "release" ? "free" : "resolved");
      try {
        const result = await changeAttention({ id, change: intent });
        if (!result.ok) setError(result.message);
      } catch {
        setError("No se pudo guardar el cambio. Volvé a intentar.");
      }
    });
  }

  async function copy() {
    const text = document.getElementById(`draft-${id}`)?.textContent;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError("Seleccioná el texto para copiar el borrador.");
    }
  }

  return (
    <div className="space-y-2" aria-busy={pending}>
      <div className="flex flex-wrap items-center gap-2">
        {optimistic === "free" ? <Button variant="primary" onClick={() => change("take")} disabled={pending}>Tomar chat</Button> : null}
        <ButtonLink href={`/leads/chats?c=${chatId}`} variant={optimistic === "free" ? "secondary" : "primary"}>Abrir conversación</ButtonLink>
        {hasDraft && optimistic !== "resolved" ? <Button variant="ghost" onClick={() => void copy()}>{copied ? "Copiado" : "Copiar borrador"}</Button> : null}
        {optimistic === "mine" ? <>
          <Button variant="ghost" onClick={() => change("release")} disabled={pending}>Liberar</Button>
          <Button variant="ghost" onClick={() => change("resolve")} disabled={pending}>Marcar atendido</Button>
        </> : null}
      </div>
      {pending ? <p role="status" className="text-xs text-lm-ink-2">Guardando…</p> : null}
      {error ? <p role="alert" className="text-xs text-lm-danger">{error}</p> : null}
    </div>
  );
}
