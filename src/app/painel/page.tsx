import type { Metadata } from "next";
import { Suspense } from "react";
import { getWorkspaceData } from "@/lib/workspace-data";
import { WorkspaceShell } from "@/components/workspace";
import { DashboardHome, DashboardOverview, ShopeeDeadlineBanner } from "@/components/dashboard-home";
import { shopeeDeadlinePanelNotice } from "@/lib/shopee-deadline";
import { workspaceDestination } from "@/lib/workspace-navigation";
import { overviewMonth, overviewSampleSize, type OverviewNote } from "@/lib/dashboard-overview";

export const metadata: Metadata = { title: "Início" };
export const dynamic = "force-dynamic";

type Workspace = Awaited<ReturnType<typeof getWorkspaceData>>;

function loadOverview({ client, context }: Workspace, companyId: string) {
  return Promise.all([
    client.rpc("company_fiscal_totals", { p_company: companyId }),
    client.from("fiscal_batches").select("id,origin,environment,created_at,operations:fiscal_operations(count),authorized:fiscal_operations(count),running:fiscal_operations(count),attention:fiscal_operations(count),report_reviews(report_imports(file_name))").eq("tenant_id",context.tenantId).eq("company_id",companyId)
      .eq("authorized.status", "authorized").in("running.status", ["queued", "preparing", "sending", "reconciling"])
      .in("attention.status", ["blocked", "uncertain", "rejected", "intervention"])
      .order("created_at",{ascending:false}).limit(3),
    client.from("fiscal_operations").select("id,recipient_name:recipient->>legalName,status,environment,competence_date,amount::text")
      .eq("tenant_id", context.tenantId).eq("company_id", companyId)
      .order("created_at", { ascending: false }).order("id").limit(overviewSampleSize),
  ]);
}

function relatedOne<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

async function OverviewContent({ data, notesHref, month }: { data: ReturnType<typeof loadOverview>; notesHref: string; month: string }) {
  const [totals, batches, latest] = await data;
  const notes = (latest.data ?? []).map(({ recipient_name, ...note }) => ({
    ...note, recipient: { legalName: recipient_name ?? "Tomador não informado" },
  })) as OverviewNote[];
  return <DashboardOverview totals={totals.data ?? {}} notes={notes}
    batches={(batches.data ?? []).map(batch => ({
      id: batch.id, origin: batch.origin, environment: batch.environment, created_at: batch.created_at,
      total: batch.operations[0]?.count ?? 0, authorized: batch.authorized[0]?.count ?? 0,
      running: batch.running[0]?.count ?? 0, attention: batch.attention[0]?.count ?? 0,
      fileName: relatedOne(relatedOne(batch.report_reviews)?.report_imports ?? null)?.file_name ?? null,
    }))} batchesUnavailable={Boolean(batches.error)} month={month} notesHref={notesHref} totalsUnavailable={Boolean(totals.error)} notesUnavailable={Boolean(latest.error)} />;
}

export default async function Dashboard({ searchParams }: {
  searchParams: Promise<{ status?: string; empresa?: string }>;
}) {
  const { status, empresa } = await searchParams;
  const workspace = await getWorkspaceData(empresa);
  const { selected } = workspace;
  const notice = selected ? shopeeDeadlinePanelNotice() : null;
  const data = selected && loadOverview(workspace, selected.id);
  return <WorkspaceShell companyId={selected?.id}>
    <DashboardHome companyName={selected?.legal_name} hasCompany={Boolean(selected)}
      importHref={selected ? workspaceDestination("imports", selected.id) : "/painel/empresas/nova"}>
      {status === "logout-error" && <p className="field-error" role="alert">Não foi possível encerrar a sessão. Tente novamente.</p>}
      {notice && <ShopeeDeadlineBanner notice={notice} standaloneHref={workspaceDestination("standalone", selected?.id)} />}
      {data && <Suspense fallback={<div className="workspace-loading-surface skeleton" role="status"><span className="sr-only">Carregando resumo…</span></div>}>
        <OverviewContent data={data} month={overviewMonth()} notesHref={workspaceDestination("invoices", selected?.id)} />
      </Suspense>}
    </DashboardHome>
  </WorkspaceShell>;
}
