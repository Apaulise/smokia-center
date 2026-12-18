"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { alterAlert } from "@/lib/openbot/alert-actions";

export function OpenBotAlert({ id, name, connected }: { id: string; name: string; connected: boolean }) {
  const [pending, start] = useTransition();
  const [active, setActive] = useState(connected);
  const [message, setMessage] = useState("");
  function run(action: "save" | "test" | "remove", form?: FormData) {
    setMessage("");
    start(async () => {
      try {
        const result = await alterAlert(id, action, form ? { url: form.get("url"), secret: form.get("secret") } : undefined);
        if (result.ok) setActive(action !== "remove");
        setMessage(result.message);
      } catch {
        setMessage("No se pudo confirmar la operación.");
      }
    });
  }
  return (
    <div className="mt-4 grid gap-3 border-t border-lm-line pt-4 text-sm">
      <strong>Intervenciones de Instagram · {name}</strong>
      <p>La etiqueta Intervenir pausa al agente. Conectá una rutina de OpenBot para recibir el enlace por Telegram.</p>
      {active ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>Rutina conectada</span>
          <Button type="button" variant="secondary" disabled={pending} onClick={() => run("test")}>Enviar prueba</Button>
          <Button type="button" variant="secondary" disabled={pending} onClick={() => run("remove")}>Desconectar avisos</Button>
        </div>
      ) : (
        <details>
          <summary className="cursor-pointer font-medium text-lm-signal-text">Conectar avisos de Telegram</summary>
          <form className="mt-3 grid max-w-xl gap-3" autoComplete="off" onSubmit={e => {
            e.preventDefault();
            run("save", new FormData(e.currentTarget));
          }}>
            <p>En OpenBot creá una rutina Webhook para <code>instagram.intervenir</code>. Pedile que devuelva solo <code>data.text</code> y elegí tu chat privado de Telegram como destino.</p>
            <label className="grid gap-1">URL del webhook
              <input required type="url" name="url" className="min-w-0 rounded-lg border border-lm-line bg-lm-raised p-2 text-lm-ink" placeholder="https://hooks.openbot.run/v1/webhooks/…" />
            </label>
            <label className="grid gap-1">Secreto de firma
              <input required type="password" name="secret" autoComplete="new-password" className="min-w-0 rounded-lg border border-lm-line bg-lm-raised p-2 text-lm-ink" placeholder="whsec_…" />
            </label>
            <Button disabled={pending} type="submit">{pending ? "Comprobando…" : "Probar y conectar"}</Button>
          </form>
        </details>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
