import Link from "next/link";
import { BillingEditor } from "@/components/billing/billing-editor";
import { ButtonLink } from "@/components/ui/button";
import { Kpi, KpiRow } from "@/components/ui/kpi-row";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";
import { Table, Td, TdSub, Th, Tr } from "@/components/ui/table";
import { billingStatuses, billingToday, formatBillingAmount, getBillingAmounts, summarizeBilling } from "@/lib/billing/model";
import { listBillingClients, listBillingEntries } from "@/lib/billing/queries";
import { listProjectOptions } from "@/lib/crm/projects/queries";

export const metadata = { title: "Facturación" };

function formatDate(date: string) {
  return new Intl.DateTimeFormat("es-AR", { timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

export default async function FacturacionPage() {
  const [{ ready, entries }, clients, projects] = await Promise.all([
    listBillingEntries(), listBillingClients(), listProjectOptions(),
  ]);
  const today = billingToday();
  const clientNames = new Map(clients.map(({ id, name }) => [id, name]));
  const projectNames = new Map(projects.map(({ id, label }) => [id, label]));
  const totals = summarizeBilling(entries, today);

  return (
    <>
      <HeaderBar breadcrumb="Gestor de Facturación" />
      <div className="mx-auto grid w-full max-w-7xl gap-7 px-4 py-7 sm:px-6 lg:px-8">
        <PageHeading title="Facturación" description="Registrá los importes acordados y los cobros recibidos por cliente y proyecto."
          action={ready && clients.length > 0 ? <BillingEditor clients={clients} projects={projects} today={today} /> : undefined} />
        {!ready ? <p role="status" className="text-sm text-lm-ink-2">Facturación requiere la migración de este entorno.</p> : null}
        {ready && !clients.length ? (
          <div className="grid justify-items-start gap-3 rounded-lm-md border border-dashed border-lm-line p-4">
            <p className="text-sm text-lm-ink-2">Creá un cliente para registrar su primer acuerdo.</p>
            <ButtonLink href="/leads/clientes" className="min-h-11">Ir a Clientes</ButtonLink>
          </div>
        ) : null}
        {ready && clients.length > 0 && !entries.length ? (
          <p className="rounded-lm-md border border-dashed border-lm-line p-4 text-sm text-lm-ink-2">Todavía no hay acuerdos registrados.</p>
        ) : null}
        {totals.map(({ currency, agreed, collected, outstanding }) => (
          <section key={currency} aria-label={`Totales en ${currency}`} className="grid min-w-0 gap-2">
            <h2 className="text-sm font-semibold text-lm-ink">{currency}</h2>
            <KpiRow>
              <Kpi label="Acordado" value={formatBillingAmount(agreed, currency)} />
              <Kpi label="Cobrado" value={formatBillingAmount(collected, currency)} />
              <Kpi label="Pendiente" value={formatBillingAmount(outstanding, currency)} />
            </KpiRow>
          </section>
        ))}
        {entries.length > 0 && (
          <Table label="Acuerdos de facturación">
            <thead><tr>
              <Th scope="col">Acuerdo</Th><Th scope="col">Fechas</Th><Th scope="col">Estado</Th>
              <Th scope="col" align="right">Acordado</Th><Th scope="col" align="right">Cobrado</Th>
              <Th scope="col" align="right">Pendiente</Th><Th scope="col"><span className="sr-only">Acción</span></Th>
            </tr></thead>
            <tbody>
              {entries.map((entry) => {
                const { agreed, collected, outstanding, status } = getBillingAmounts(entry, today);
                return (
                  <Tr key={entry.id}>
                    <Td className="min-w-44">
                      <span className="font-medium">{entry.title}</span>
                      <TdSub><Link href={`/leads/clientes/${entry.client_id}`} className="underline underline-offset-2">{clientNames.get(entry.client_id)}</Link>
                        {entry.project_id && <> · <Link href={`/leads/proyectos/${entry.project_id}`} className="underline underline-offset-2">{projectNames.get(entry.project_id)}</Link></>}
                      </TdSub>
                      <details className="mt-1 text-xs text-lm-ink-2">
                        <summary className="cursor-pointer">Ítems y cobros</summary>
                        <ul className="grid gap-1 py-1">
                          {entry.items.map(({ detail, amount_minor }, index) => <li key={index}>{detail} · {formatBillingAmount(amount_minor, entry.currency)}</li>)}
                          {entry.payments.map(({ paid_on, amount_minor }, index) => <li key={index}>Cobro {formatDate(paid_on)} · {formatBillingAmount(amount_minor, entry.currency)}</li>)}
                        </ul>
                      </details>
                    </Td>
                    <Td className="whitespace-nowrap">{formatDate(entry.agreed_on)}
                      <TdSub>{entry.due_on ? `Vence ${formatDate(entry.due_on)}` : "Sin vencimiento"}</TdSub>
                    </Td>
                    <Td className="whitespace-nowrap">{billingStatuses[status]}</Td>
                    <Td numeric className="whitespace-nowrap">{formatBillingAmount(agreed, entry.currency)}</Td>
                    <Td numeric className="whitespace-nowrap">{formatBillingAmount(collected, entry.currency)}</Td>
                    <Td numeric className="whitespace-nowrap">{formatBillingAmount(outstanding, entry.currency)}</Td>
                    <Td><BillingEditor entry={entry} clients={clients} projects={projects} today={today} /></Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </div>
    </>
  );
}
