import { UserRound, UsersRound } from "lucide-react";

import { Segmented, SegmentedLink } from "@/components/ui/tabs";

export type AgendaScope = "mine" | "team";

export function AgendaScopeToggle({ scope, view, date, hasTeam, teamAvailable, type, list }: {
  scope: AgendaScope;
  view: string;
  date: string;
  hasTeam: boolean;
  teamAvailable: boolean;
  type?: string;
  list?: string;
}) {
  if (!hasTeam) return null;
  const params = new URLSearchParams({ view, date });
  if (type) params.set("type", type);
  if (list) params.set("list", list);
  const href = `/leads/agenda?${params.toString()}`;

  return (
    <Segmented>
      <SegmentedLink href={href} active={scope === "mine"} aria-current={scope === "mine" ? "page" : undefined} className="h-10 sm:h-7">
        <UserRound className="mr-1.5 size-3.5" strokeWidth={1.5} /> Mi agenda
      </SegmentedLink>
      {teamAvailable ? (
        <SegmentedLink href={`${href}&scope=team`} active={scope === "team"} aria-current={scope === "team" ? "page" : undefined} className="h-10 sm:h-7">
          <UsersRound className="mr-1.5 size-3.5" strokeWidth={1.5} /> Equipo
        </SegmentedLink>
      ) : (
        <span className="flex h-7 cursor-not-allowed items-center rounded-[6px] px-3 text-[13px] text-lm-ink-3 opacity-50" title="Falta aplicar la actualización de base de datos">
          <UsersRound className="mr-1.5 size-3.5" strokeWidth={1.5} /> Equipo
        </span>
      )}
    </Segmented>
  );
}
