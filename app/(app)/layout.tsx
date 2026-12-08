import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AgencyNavigation } from "@/components/agency/navigation";
import { ProfileAvatar } from "@/components/shell/profile-avatar";
import { Sidebar } from "@/components/shell/sidebar";
import { SpotlightTracking } from "@/components/shell/spotlight-tracking";
import { countKnowledgeNotes } from "@/lib/brand/knowledge/queries";
import { countOpenContentItems } from "@/lib/brand/planner/queries";
import { countBrandPosts } from "@/lib/brand/queries";
import { countLeadLists, countTodayAppointments } from "@/lib/leads/queries";
import { countPendingApprovals } from "@/lib/ops/queries";
import { displayName, getProfile } from "@/lib/profile/queries";
import { getCurrentUser } from "@/lib/supabase/server";

/**
 * Shell de todo lo autenticado. El middleware ya bloquea el acceso sin sesión;
 * esta comprobación es la segunda barrera, por si alguna ruta quedara fuera del
 * matcher.
 *
 * "Vidrio" (CLAUDE.md §6): en desktop la barra lateral y el escenario son dos
 * paneles que flotan sobre el fondo, con 12px de aire (`--lm-shell-gap`). En
 * mobile no hay aire: la barra superior y el escenario van a sangre.
 */
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const [user, requestHeaders] = await Promise.all([getCurrentUser(), headers()]);
  if (!user) redirect("/login");
  if (requestHeaders.get("x-chat-pilot") === "1") {
    return <main className="lm-touch-controls min-w-0">{children}</main>;
  }

  // Embebido como preview en la pantalla global (ver proxy.ts): sólo el contenido.
  if (requestHeaders.get("x-preview") === "1") {
    // El preview se ve a ~30% de tamaño: animaciones y fondo fijo sólo cuestan CPU.
    // Sin shell alrededor, `--lm-shell-y` vale 0 (las pantallas de alto fijo usan todo el iframe).
    return (
      <>
        <style>{`:root{--lm-shell-y:0px!important}body{background:var(--color-lm-bg)!important}*,*::before,*::after{animation:none!important;transition:none!important}`}</style>
        <main className="min-w-0">{children}</main>
      </>
    );
  }

  return (
    <div className="lm-app-shell flex min-h-dvh w-full min-w-0 flex-col lg:flex-row lg:gap-(--lm-shell-gap) lg:p-(--lm-shell-gap)">
      <SpotlightTracking />
      <div className="lm-ambient" aria-hidden />
      <Sidebar
        profile={<Suspense fallback={<SidebarIdentity name={displayName({ alias: null, avatarUrl: null }, user.email)} avatarUrl={null} />}>
          <SidebarProfile email={user.email} />
        </Suspense>}
        badges={{
          "/leads/lista": <Suspense><SidebarCount read={countLeadLists} /></Suspense>,
          "/leads/agenda": <Suspense><SidebarCount read={countTodayAppointments} /></Suspense>,
          "/marca/contenido": <Suspense><SidebarCount read={countBrandPosts} /></Suspense>,
          "/marca/planificador": <Suspense><SidebarCount read={countOpenContentItems} /></Suspense>,
          "/marca/conocimiento": <Suspense><SidebarCount read={countKnowledgeNotes} /></Suspense>,
          "/operaciones/aprobaciones": <Suspense><SidebarCount read={countPendingApprovals} /></Suspense>,
        }}
      />
      {/* overflow-clip y no hidden: recorta las esquinas sin volverse contenedor de scroll, así `sticky` sigue pegándose a la ventana. */}
      <main className="lm-stage lm-touch-controls min-w-0 flex-1 lg:overflow-clip lg:rounded-lm-2xl">
        <AgencyNavigation />
        {children}
      </main>
    </div>
  );
}

async function SidebarCount({ read }: { read: () => Promise<number> }) {
  const count = await read().catch(() => 0);
  return count > 0 ? count : null;
}

async function SidebarProfile({ email }: { email?: string }) {
  const profile = await getProfile();
  return <SidebarIdentity name={displayName(profile, email)} avatarUrl={profile.avatarUrl} />;
}

function SidebarIdentity({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  return <>
    <ProfileAvatar url={avatarUrl} name={name} className="size-[30px] text-xs" />
    <span title={name} className="min-w-0 flex-1 truncate text-[13px] text-lm-ink">{name}</span>
  </>;
}
