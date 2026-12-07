import { ReplayForm } from "@/components/leads/chats/replay-form";
import { ButtonLink } from "@/components/ui/button";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";

export const metadata = { title: "Evaluaciones del agente" };

export default function ReplayPage() {
  return <>
    <HeaderBar breadcrumb="Gestor de Leads / Chats / Evaluaciones" />
    <div className="mx-auto grid w-full max-w-4xl gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeading title="Evaluaciones del agente" description="Reproducí situaciones de Instagram y compará la decisión con el resultado esperado. Las pruebas son en observación."
        action={<ButtonLink href="/leads/chats" variant="ghost">Volver a Chats</ButtonLink>} />
      <ReplayForm />
    </div>
  </>;
}
