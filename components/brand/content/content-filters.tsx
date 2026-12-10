import { LiveFilterBar } from "@/components/ui/live-filter-bar";

const kinds = [
  { value: "", label: "Todos" },
  { value: "REEL", label: "Reel" },
  { value: "POST", label: "Post" },
  { value: "CARRUSEL", label: "Carrusel" },
  { value: "HISTORIA", label: "Historia" },
  { value: "VIDEO", label: "Video" },
  { value: "SHORT", label: "Short" },
];

const sortOptions = [
  { value: "published_at", label: "Fecha de publicación" },
  { value: "views", label: "Vistas" },
  { value: "likes", label: "Me gusta" },
  { value: "comments", label: "Comentarios" },
  { value: "reel_avg_watch_time_ms", label: "Tiempo promedio de reproducción" },
  { value: "reel_skip_rate", label: "Tasa de salto" },
  { value: "saved", label: "Guardados" },
  { value: "shares", label: "Compartidos" },
  { value: "new_followers", label: "Seguidores ganados" },
];

export function ContentFilters({ basePath, current, median }: {
  basePath: string;
  current: { kind?: string; sort?: string; dir?: string; from?: string; to?: string };
  median?: string | null;
}) {
  return (
    <search aria-label="Filtros de la biblioteca" className="grid min-w-0 gap-2 border-b border-lm-line pb-4">
      <LiveFilterBar action={basePath} fields={[
        { name: "kind", label: "Formato", value: current.kind ?? "", options: kinds },
        { name: "sort", label: "Ordenar por", value: current.sort ?? "published_at", resetValue: "published_at", options: sortOptions },
        { name: "dir", label: "Dirección", value: current.dir ?? "desc", resetValue: "desc", options: [
          { value: "desc", label: "Mayor a menor" }, { value: "asc", label: "Menor a mayor" },
        ] },
        { name: "from", label: "Desde", kind: "date", value: current.from ?? "" },
        { name: "to", label: "Hasta", kind: "date", value: current.to ?? "" },
      ]} />
      {median ? <p className="text-xs text-lm-ink-2">Mediana de referencia · <span className="font-mono text-lm-ink">{median}</span></p> : null}
    </search>
  );
}
