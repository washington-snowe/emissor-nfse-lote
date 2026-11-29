import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { WorkspaceShell } from "@/components/workspace";
import { PageHeader, EmptyState } from "@/components/page-header";
import { StandaloneInvoiceForm } from "@/components/standalone-invoice-form";
import { getWorkspaceData } from "@/lib/workspace-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureAutomaticFiscalSetup } from "@/lib/automatic-fiscal-setup";
import { parseFiscalProfile } from "@/lib/nfse/profile";
import { cleanFiscalPerson } from "@/lib/nfse/review";
import { todayInBrazil, type StandaloneDefaults } from "@/lib/nfse/standalone";
import { selectedFiscalEnvironment, fiscalEnvironmentEnabled } from "@/lib/nfse/environment";
import { emailConfig } from "@/lib/email/config";
import shopee from "../../../../../integrations/marketplaces/shopee-recipient.json";
import { issueStandalone } from "../actions";

export const metadata: Metadata = { title: "Nota avulsa" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ empresa?: string }> }) {
  const { empresa } = await searchParams;
  const workspace = await getWorkspaceData(empresa);
  const { client, context, selected } = workspace;
  const environment = selectedFiscalEnvironment(process.env);
  if (selected) await ensureAutomaticFiscalSetup(selected.id, workspace).catch(() => undefined);
  const admin = createAdminClient();
  const [company, current, template, certificate, production, schema] = selected ? await Promise.all([
    client.from("companies").select("cnpj,tax_regime").eq("id", selected.id).eq("tenant_id", context.tenantId).maybeSingle(),
    client.from("company_fiscal_profiles").select("id,version,configuration,configuration_sha256").eq("company_id", selected.id).eq("tenant_id", context.tenantId).order("version", { ascending: false }).limit(1).maybeSingle(),
    client.from("standalone_templates").select("version,profile_id,defaults").eq("company_id", selected.id).eq("tenant_id", context.tenantId).eq("provider", "shopee").order("version", { ascending: false }).limit(1).maybeSingle(),
    client.from("company_certificates").select("id").eq("company_id", selected.id).eq("tenant_id", context.tenantId).eq("status", "active").gt("valid_until", new Date().toISOString()).limit(1).maybeSingle(),
    environment === "production" ? client.rpc("production_report_status", { p_company: selected.id }) : null,
    admin?.rpc("fiscal_standalone_environment_ready"),
  ]) : [null, null, null, null, null, null];
  const profile = company?.data && current?.data ? parseFiscalProfile(current.data.configuration, company.data.cnpj, company.data.tax_regime) : null;
  let initial: StandaloneDefaults | null = profile ? { configuration: profile, recipient: cleanFiscalPerson(shopee.recipient), commissionType: "Comissões de afiliado Shopee" } : null;
  if (initial && company?.data && current?.data && template?.data && template.data.profile_id === current.data.id) {
    const saved = template.data.defaults;
    const configuration = parseFiscalProfile(saved.configuration, company.data.cnpj, company.data.tax_regime);
    try {
      if (configuration && typeof saved.commissionType === "string") initial = { configuration, recipient: cleanFiscalPerson(saved.recipient),
        intermediary: saved.intermediary ? cleanFiscalPerson(saved.intermediary) : undefined, commissionType: saved.commissionType };
    } catch { /* A malformed historical template never replaces the validated base profile. */ }
  }
  const productionReady = !production?.error && production?.data?.ready === true && production?.data?.danfseSource === "local_nt008";
  const available = !schema?.error && schema?.data === true && !template?.error;
  return <WorkspaceShell active="standalone" companyId={selected?.id}><div className="dashboard-content standalone-page">
    <PageHeader title="Nota avulsa" description={selected ? `Emissão individual por ${selected.legal_name}.` : "Cadastre a empresa que vai emitir suas notas."}
      actions={<Link className="btn btn--secondary" href={selected ? `/painel/notas?empresa=${selected.id}` : "/painel/notas"}>Minhas notas</Link>} />
    {!selected ? <EmptyState icon={null} title="Comece pela empresa emissora" actions={<Link className="btn btn--primary" href="/painel/empresas/nova">Cadastrar empresa</Link>}>Cadastre o CNPJ e configure o certificado A1 para preparar uma nota.</EmptyState> :
      !initial || !current?.data ? <EmptyState icon={null} title="Conclua a configuração da empresa" actions={<Link className="btn btn--primary" href={`/painel/empresas/${selected.id}/fiscal`}>Configurar serviço</Link>}>Confirme os dados do serviço antes de preparar a nota individual.</EmptyState> :
      !available ? <EmptyState icon={null} title="Emissão individual temporariamente indisponível">Estamos concluindo a atualização deste fluxo. Tente novamente em instantes.</EmptyState> :
      <StandaloneInvoiceForm key={`${selected.id}:${current.data.id}`} initial={initial} companyId={selected.id} profileVersion={current.data.version}
        requestId={randomUUID()} templateVersion={template?.data?.version ?? 0} competenceDate={todayInBrazil()} environment={environment}
        productionReady={productionReady} emailAvailable={emailConfig(process.env).enabled}
        readiness={!certificate?.data ? "Cadastre um certificado A1 válido para concluir a emissão." : !fiscalEnvironmentEnabled(environment, process.env) ? "A transmissão está pausada. A preparação será mantida na fila." : "Confira os dados antes de confirmar o envio."}
        action={issueStandalone.bind(null, selected.id, current.data.id, current.data.configuration_sha256)} />}
  </div></WorkspaceShell>;
}
