import { ArchiveImport } from "@/components/archive-import";
import { PageHeader } from "@/components/page-header";
import type {Metadata} from "next";
import {notFound} from "next/navigation";
import {getOwnedReviewReport} from "@/lib/report-review-data";
import {Suspense} from "react";
import {WorkspaceShell} from "@/components/workspace";
import {ImportedReportReview} from "@/components/imported-report-review";
export const metadata:Metadata={title:"Revisão da importação"};
export const dynamic="force-dynamic";
export const maxDuration=60;
export default async function SavedReport({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  if(!/^[0-9a-f-]{36}$/i.test(id))notFound();
  const report=await getOwnedReviewReport(id);
  if(!report)notFound();
  return <WorkspaceShell active="history" companyId={report.company_id}><div className="dashboard-content report-page">
    <PageHeader title="Revisão do relatório" description={report.file_name}
      actions={<ArchiveImport id={id} fileName={report.file_name} historyHref={`/painel/importacoes/historico?empresa=${report.company_id}`} />}
      back={{ href: `/painel/importacoes/historico?empresa=${report.company_id}`, label: "Importações salvas" }} />
    <Suspense fallback={<div className="skeleton workspace-loading-surface" role="status" aria-label="Carregando revisão" />}><ImportedReportReview id={id}/></Suspense>
  </div></WorkspaceShell>;
}
