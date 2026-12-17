"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { changeOpenBotAccess } from "@/lib/openbot/actions";

export function OpenBotAccess({ active }: { active: boolean | null }) {
  const [pending, startTransition] = useTransition();
  const [token, setToken] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");

  if (active === null) return <p role="alert">No se pudo consultar el estado de OpenBot.</p>;

  function change() {
    if (active && !window.confirm("¿Revocar el token? OpenBot perderá el acceso a tus prospectos.")) return;
    setFeedback("");
    startTransition(async () => {
      try {
        const next = await changeOpenBotAccess(active ? "revoke" : "create");
        setToken(next);
        setFeedback(next ? "" : "Token revocado.");
      } catch {
        setFeedback("No se pudo cambiar el acceso. Actualizá la página para verificar el estado.");
      }
    });
  }

  return (
    <div className="grid gap-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>{active ? "Token activo · Solo lectura" : "Sin acceso"}</span>
        <Button type="button" disabled={pending} variant={active ? "danger" : "secondary"} onClick={change}>
          {pending ? "Guardando…" : active ? "Revocar token" : "Generar token"}
        </Button>
      </div>
      {active && token && (
        <div className="grid min-w-0 gap-2">
          <label htmlFor="openbot-token">Guardá este token ahora. Solo se muestra una vez.</label>
          <input id="openbot-token" readOnly autoComplete="off" value={token} onFocus={e => e.target.select()}
            className="min-w-0 rounded-lm-sm border border-lm-line bg-transparent p-2 font-mono text-lm-ink" />
          <div className="flex gap-2">
            <Button type="button" onClick={async () => {
              try {
                await navigator.clipboard.writeText(token);
                setFeedback("Token copiado.");
              } catch {
                setFeedback("Seleccioná el token y copialo manualmente.");
              }
            }}>Copiar</Button>
            <Button type="button" variant="ghost" onClick={() => { setToken(null); setFeedback(""); }}>Ocultar</Button>
          </div>
        </div>
      )}
      {feedback && <p role="status" className="text-lm-ink-2">{feedback}</p>}
    </div>
  );
}
