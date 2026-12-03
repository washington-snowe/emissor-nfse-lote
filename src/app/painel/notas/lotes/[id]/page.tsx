import {BatchProgress} from "@/components/batch-summary";
import type {BatchSummary} from "@/lib/operational-alerts";
import { PageHeader } from "@/components/page-header";
import {attachEmailStatuses} from "@/lib/email/display";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/tenancy-server";
import { WorkspaceShell } from "@/components/workspace";
import { FiscalOperationList, type OperationDisplay } from "@/components/fiscal-operation-list";
import { FiscalControls } from "@/components/fiscal-controls";
import { FiscalRefresh } from "@/components/fiscal-refresh";
export const metadata: Metadata = { title: "Lote de notas" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export default async function Batch({ params }: { params: Promise<{ id: string }> }) {
  const { client, context } = await requireWorkspace(); const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [batch, list, diagnostics, progress] = await Promise.all([
    client.from("fiscal_batches").select("id,origin,company_id,environment").eq("id", id).eq("tenant_id", context.tenantId).maybeSingle(),
    client.rpc("list_fiscal_operations", { p_batch: id, p_limit: 500 }),
    client.rpc("fiscal_diagnostics_ready"),
    client.rpc("fiscal_batch_summary",{p_batch:id}),
  ]);
  if (batch.error || !batch.data) notFound();
  if (list.error) throw new Error("Fiscal batch unavailable");
  const operations = await attachEmailStatuses(client,context.tenantId,(list.data ?? []) as OperationDisplay[]);
  const summary=progress.error?null:progress.data as BatchSummary|null;
  return <WorkspaceShell email={context.user.email} active="invoices" companyId={batch.data.company_id}><div className="dashboard-content company-page"><PageHeader title={batch.data.origin === "standalone" ? "Nota avulsa" : "Lote de notas"}
      description={`${summary?.total??operations.length} ${(summary?.total??operations.length) === 1 ? "nota" : "notas"} · ${batch.data.environment === "production" ? "Produção" : "Homologação"}`}
      back={{ href: `/painel/notas?empresa=${batch.data.company_id}`, label: "Notas" }} />
    {(diagnostics.error||diagnostics.data!==true)&&<p className="save-notice">Novas transmissões aguardam a atualização do registro técnico. Operações já enviadas continuam permitindo somente consulta.</p>}
    {summary?<BatchProgress summary={summary}/>:<p className="save-notice">O resumo está temporariamente indisponível.</p>}
    <div className="batch-actions report-back">{summary?.attention!==0&&<FiscalControls batchId={batch.data.id} />}<FiscalRefresh continuous waiting={Boolean(summary&&(summary.pending>0||summary.emailPending>0))||operations.some(operation => ["queued", "preparing", "sending", "uncertain", "reconciling"].includes(operation.status))} />
    </div>{summary?.emailRequested&&<p className="field-hint batch-delivery-notice">Após a autorização, os documentos são enviados automaticamente aos destinos confirmados na revisão. Você pode acompanhar a entrega nos detalhes de cada nota.</p>}{summary&&summary.total>operations.length&&<p className="field-hint">Detalhes das primeiras {operations.length} notas; o resumo considera o lote completo.</p>}<FiscalOperationList operations={operations} />
  </div></WorkspaceShell>;
}
