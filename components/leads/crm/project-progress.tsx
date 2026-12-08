export function ProjectTaskProgress({ completed, total }: { completed: number; total: number }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-lm-ink-2">
        <span>Tareas</span>
        <span className="tabular-nums">{total ? `${completed} de ${total} completadas` : "Sin tareas"}</span>
      </div>
      {total ? (
        <progress aria-label="Tareas completadas" value={completed} max={total}
          className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-lm-ink/10 [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-lm-success [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-lm-success" />
      ) : <div aria-hidden className="h-1.5 rounded-full bg-lm-ink/10" />}
    </div>
  );
}
