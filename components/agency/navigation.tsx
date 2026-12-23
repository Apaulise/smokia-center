"use client";

import { IntentLink as Link } from "@/components/shell/intent-link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { agencySections, contentLinks, deliveryLinks, salesLinks } from "@/components/agency/sections";
import { usePendingPath } from "@/components/shell/navigation-state";
import { LinkPending } from "@/components/ui/link-pending";
import { cn } from "@/lib/utils";

export function AgencyNavigation() {
  const pathname = usePathname();
  const pending = usePendingPath();
  const section = agencySections.find(({ route }) => route.test(pathname));
  const paths = section?.key === "ventas" ? salesLinks : section?.key === "entregas" ? deliveryLinks : section?.key === "contenido" ? contentLinks : [];
  if (!section || !paths.length) return null;

  const current = paths.find(({ path }) => pathname === path || pathname.startsWith(`${path}/`));
  return <AgencySubmenu section={section.label} links={paths} activeHref={current?.href}
    pendingHref={paths.find(({ path }) => pending === path)?.href} />;
}

export function AgencySubmenu({ section, links, activeHref, pendingHref }: {
  section: string;
  links: readonly { label: string; href: string }[];
  activeHref?: string;
  pendingHref?: string;
}) {
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    const menu = nav.current;
    const current = menu?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!menu || !current || menu.scrollWidth <= menu.clientWidth) return;

    const start = current.offsetLeft - 8;
    const end = current.offsetLeft + current.offsetWidth + 8;
    if (start < menu.scrollLeft) menu.scrollLeft = start;
    else if (end > menu.scrollLeft + menu.clientWidth) menu.scrollLeft = end - menu.clientWidth;
  }, [activeHref, section]);

  return (
    <nav ref={nav} aria-label={`Vistas de ${section}`} className="lm-agency-nav relative flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain border-b border-lm-line px-3 sm:px-6">
      {links.map(({ label, href }) => {
        const active = href === activeHref;
        return <Link key={href} href={href} aria-current={active ? "page" : undefined}
          className={cn("relative inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-lm-sm px-2.5 text-sm font-medium transition-colors duration-100 focus-visible:lm-focus motion-reduce:transition-none sm:h-10",
            active ? "bg-lm-signal-soft font-semibold text-lm-signal-text" : "text-lm-ink-2 hover:bg-lm-ink/6 hover:text-lm-ink",
            pendingHref === href && !active && "bg-lm-ink/6")}>
          {label}<LinkPending />
        </Link>;
      })}
    </nav>
  );
}
