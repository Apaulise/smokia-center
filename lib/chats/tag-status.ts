import type { TagSyncResult } from "@/lib/chats/tags";

export function tagStatus(health: TagSyncResult[] | undefined, now: number, syncError: boolean, listError: boolean) {
  if (listError) return { warning: true, text: "No se pudo actualizar la lista completa. Reintentando…" };
  if (syncError || health?.some(h => h.error)) return { warning: true, text: "Sincronización incompleta. Revisá la conexión con Zernio." };
  if (!health?.length) return { warning: false, text: "Verificando etiquetas…" };
  const pending = health.reduce((n, h) => n + h.unresolved, 0);
  if (pending) return { warning: true, text: `Etiquetas con diferencias pendientes · ${pending}` };
  const age = now - Math.min(...health.map(h => Date.parse(h.checkedAt)));
  if (!Number.isFinite(age) || age > 15 * 60_000) return { warning: true, text: "La revisión de etiquetas está demorada." };
  const updated = health.reduce((n, h) => n + h.updated, 0);
  const time = age < 60_000 ? "recién" : `hace ${Math.floor(age / 60_000)} min`;
  return { warning: false, text: `Etiquetas revisadas ${time}` + (updated ? ` · ${updated} corregidas` : "") };
}
