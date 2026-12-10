export type TelegramAlert = {
  kind: "instagram" | "call" | "task";
  target_id: string;
  reason: string;
  label: string;
  event_at: string;
};

const ARGENTINA_HOUR = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "America/Argentina/Buenos_Aires",
});
const CALL_LABELS: Record<string, string> = {
  discovery: "Llamada de descubrimiento",
  sales: "Llamada de venta",
  onboarding: "Llamada de onboarding",
};
const TASK_LABELS: Record<string, string> = {
  project: "Tarea prioritaria de proyecto",
  client: "Tarea prioritaria de cliente",
};

export function formatTelegramAlert(alert: TelegramAlert, appUrl: string) {
  const targetId = encodeURIComponent(alert.target_id);
  const label = Array.from(alert.label.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim()).slice(0, 110).join("");
  let headline: string;
  let detail: string;
  let path: string;
  let action: string;

  switch (alert.kind) {
    case "instagram":
      headline = "Instagram · DM para atender";
      detail = alert.reason === "agenda" ? "Hay una señal para coordinar una llamada." : "Hay una señal de interés comercial.";
      path = `/leads/chats?c=${targetId}`;
      action = "Abrir conversación";
      break;
    case "call":
      headline = CALL_LABELS[alert.reason] ?? "Llamada próxima";
      detail = `Empieza a las ${ARGENTINA_HOUR.format(new Date(alert.event_at))} (Argentina).`;
      path = `/leads/agenda#llamada-${targetId}`;
      action = "Abrir llamada";
      break;
    case "task":
      headline = TASK_LABELS[alert.reason] ?? "Tarea de prioridad alta";
      detail = "Vence hoy.";
      path = `/leads/seguimiento/tareas#tarea-${targetId}`;
      action = "Abrir tarea";
      break;
  }

  return {
    text: [headline, label, detail].filter(Boolean).join("\n"),
    url: new URL(path, appUrl).toString(),
    action,
  };
}

export function previewTelegramAlerts(appUrl = "https://altab.example") {
  const target_id = "00000000-0000-4000-8000-000000000001";
  const event_at = "2026-12-08T17:15:00Z";
  const samples: TelegramAlert[] = [
    { kind: "instagram", reason: "agenda", label: "@prospecto.demo", target_id, event_at },
    { kind: "call", reason: "discovery", label: "Descubrimiento con cliente demo", target_id, event_at },
    { kind: "task", reason: "project", label: "Enviar propuesta del proyecto demo", target_id, event_at },
  ];
  return samples.map((alert) => formatTelegramAlert(alert, appUrl));
}
