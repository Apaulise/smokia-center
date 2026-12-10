"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { saveTelegramAlerts, startTelegramPairing } from "@/lib/crm/telegram/actions";
import { previewTelegramAlerts } from "@/lib/crm/telegram/messages";
import type { getTelegramAlertsSettings } from "@/lib/crm/telegram/settings";

type Props = Awaited<ReturnType<typeof getTelegramAlertsSettings>>;
const errors: Record<string, string> = {
  rate_limited: "Telegram limitó los envíos. Se reintenta según el plazo indicado por Telegram.",
  bot_unauthorized: "Telegram rechazó la credencial del bot.",
  chat_forbidden: "El bot no tiene permiso para escribirle a tu chat. Revisá que siga habilitado en Telegram.",
  message_rejected: "Telegram rechazó una alerta.",
  telegram_unavailable: "Telegram no confirmó la entrega. Se reintenta mientras la alerta siga vigente.",
};

export function TelegramAlertsSetting({ ready, mode, status, accounts }: Props) {
  const router = useRouter();
  const [feedback, formAction, saving] = useActionState(saveTelegramAlerts, null);
  const [pairing, setPairing] = useState<Awaited<ReturnType<typeof startTelegramPairing>>>(null);
  const [pending, start] = useTransition();
  const live = mode === "live";
  const busy = pending || saving;

  return (
    <div className="grid gap-4 text-sm">
      {!ready ? <p role="status" className="text-lm-ink-2">La configuración de alertas requiere la migración de este entorno.</p> : null}
      {ready && !live ? (
        <p role="status" className="text-lm-ink-2">
          {mode === "preview" ? "Modo simulación. Los ejemplos usan datos ficticios." : "El bot todavía no está habilitado en este entorno."}
        </p>
      ) : null}

      {ready && live && !status?.linked ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => {
              start(async () => {
                try {
                  setPairing(await startTelegramPairing());
                } catch {
                  setPairing({ ok: false, message: "No se pudo crear el enlace de conexión." });
                }
              });
            }}>
              {pending ? "Un momento…" : "Vincular mi Telegram"}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => start(() => router.refresh())}>
              Actualizar estado
            </Button>
          </div>
          {pairing ? (
            <div className="grid gap-1" role={pairing.ok ? "status" : "alert"}>
              <p>{pairing.message}</p>
              {pairing.pairUrl ? (
                <a className="w-fit font-medium text-lm-signal-text underline" href={pairing.pairUrl}
                  target="_blank" rel="noopener noreferrer">Abrir el bot en Telegram</a>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {ready && status?.linked ? (
        <form key={`${status.instagram_account_id}-${status.call_alerts}-${status.task_alerts}-${status.active}`}
          className="grid gap-3" action={formAction}>
          <p className="font-medium">{status.active && live ? "Telegram vinculado · Alertas activas" : "Telegram vinculado · Alertas pausadas"}</p>
          {live ? (
            <fieldset className="grid gap-2" disabled={busy}>
              <label className="grid gap-1">
                <span>DMs comerciales de mi marca personal</span>
                <Select name="account" defaultValue={status.instagram_account_id ?? ""} className="max-w-sm">
                  <option value="">Sin alertas de Instagram</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.handle ? `@${account.handle}` : account.display_name ?? "Cuenta de Instagram"}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="calls" defaultChecked={status.call_alerts} />
                Mis llamadas en los próximos 30 minutos
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="tasks" defaultChecked={status.task_alerts} />
                Tareas de prioridad alta que me corresponden y vencen hoy
              </label>
            </fieldset>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {live ? <Button type="submit" name="operation" value="enable" disabled={busy}>
              {status.active ? "Guardar preferencias" : "Activar alertas"}
            </Button> : null}
            {status.active ? <Button type="submit" name="operation" value="pause" variant="secondary" disabled={busy}>
              Pausar alertas
            </Button> : null}
            <Button type="submit" name="operation" value="unlink" variant="secondary" disabled={busy}>
              Desvincular
            </Button>
          </div>
          {status.last_sent_at ? (
            <p className="text-lm-ink-2">
              {new Intl.DateTimeFormat("es-AR", {
                dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires",
              }).format(new Date(status.last_sent_at))} · Última entrega (Argentina)
            </p>
          ) : null}
          {status.last_error && errors[status.last_error] ? <p className="text-lm-ink-2" role="status">{errors[status.last_error]}</p> : null}
        </form>
      ) : null}
      {feedback ? <p role={feedback.ok ? "status" : "alert"}>{feedback.message}</p> : null}

      <details className="rounded-lm-md border border-lm-line px-3 py-2">
        <summary className="cursor-pointer font-medium">Ver cómo llegan los avisos</summary>
        <p className="mt-2 text-lm-ink-2">Ejemplos con datos ficticios. Los botones reales abren la ficha correspondiente en el CRM.</p>
        <div className="mt-3 grid gap-2 lg:grid-cols-3">
          {previewTelegramAlerts().map((sample) => (
            <div key={sample.action} className="rounded-lm-md bg-lm-raised p-3">
              <p className="whitespace-pre-line">{sample.text}</p>
              <p className="mt-2 font-medium text-lm-signal-text">{sample.action}</p>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
