"use client";

import { usePathname } from "next/navigation";
import { Building2, CalendarDays, ChartNoAxesCombined, FolderKanban, LayoutDashboard, ListChecks, Wallet } from "lucide-react";
import Link from "next/link";

import { usePendingPath } from "@/components/shell/navigation-state";
import { cn } from "@/lib/utils";

const sections = [
  { label: "Resumen", href: "/leads/agencia", icon: LayoutDashboard, match: /^\/leads\/agencia$/ },
  { label: "CRM", href: "/leads/embudo", icon: Building2, match: /^\/leads\/(embudo|clientes|objetivo)(\/|$)|^\/leads\/[\da-f-]{36}$/i },
  { label: "Llamadas", href: "/leads/agenda", icon: CalendarDays, match: /^\/leads\/agenda(\/|$)/ },
  { label: "Finanzas", href: "/facturacion", icon: Wallet, match: /^\/facturacion(\/|$)/ },
  { label: "Proyectos", href: "/leads/proyectos", icon: FolderKanban, match: /^\/leads\/proyectos(\/|$)/ },
  { label: "Tareas", href: "/leads/seguimiento/tareas", icon: ListChecks, match: /^\/leads\/seguimiento\/tareas(\/|$)/ },
  { label: "Contenido", href: "/leads/agencia/contenido", icon: ChartNoAxesCombined, match: /^\/leads\/agencia\/contenido$|^\/marca\/(contenido|analisis|planificador)(\/|$)/ },
] as const;

export function AgencyNavigation() {
  const pathname = usePathname();
  const pending = usePendingPath();
  const current = sections.find((section) => section.match.test(pathname));
  if (!current && pathname !== "/leads") return null;

  return (
    <nav aria-label="Operación de la agencia" className="border-b border-lm-line px-3 py-2 sm:px-5 lg:px-7">
      <ul className="flex flex-wrap gap-0.5">
        {sections.map(({ href, label, icon: Icon, match }) => {
          const active = current?.href === href;
          const loading = pending !== null && match.test(pending) && !active;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? pathname === href ? "page" : "location" : undefined}
                className={cn(
                  "lm-pressable inline-flex min-h-10 items-center gap-1.5 rounded-lm-sm px-2.5 text-[13px] font-medium whitespace-nowrap motion-safe:transition-colors focus-visible:lm-focus sm:px-3",
                  active ? "bg-lm-signal-soft text-lm-signal-text" : "text-lm-ink-2 hover:bg-lm-ink/6 hover:text-lm-ink",
                  loading && "bg-lm-ink/6 text-lm-ink",
                )}
              >
                <Icon size={15} strokeWidth={1.65} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
