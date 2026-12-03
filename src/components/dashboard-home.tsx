import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, FileText, FileSpreadsheet } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { money } from "@/lib/billing/catalog";
import { operationStatus, formatFiscalBrl } from "@/lib/nfse/status";
import { overviewSampleSize, overviewSummary, type OverviewNote } from "@/lib/dashboard-overview";

export function DashboardHome({ companyName, importHref, hasCompany = true, children }: {
  companyName?: string; importHref: string; hasCompany?: boolean; children: ReactNode;
}) {
  return <div className="dashboard-content overview-page">
    <PageHeader title="Início" description={companyName ? "Suas emissões e o que precisa da sua atenção." : "Cadastre sua empresa para emitir suas primeiras notas."}
      actions={<Link className="btn btn--primary" prefetch={false} href={importHref}>
        {hasCompany ? "Importar relatório" : "Cadastrar empresa"} <ArrowRight size={16} aria-hidden="true" />
      </Link>} />
    {children}
  </div>;
}

export function ShopeeDeadlineBanner({ notice, standaloneHref }: {
  notice: { title: string; message: string; instructions: string }; standaloneHref: string;
}) {
  return <section className="save-notice shopee-deadline-notice" data-tone="warning" aria-labelledby="shopee-deadline-title">
    <h2 id="shopee-deadline-title">{notice.title}</h2>
    <p>{notice.message}</p>
    <div>
      <Link className="text-link" href={standaloneHref} prefetch={false}>Emitir nota avulsa</Link>
      <a className="text-link" href={notice.instructions}>Como enviar o PDF</a>
    </div>
  </section>;
}

export function DashboardOverview({ totals, notes, month, notesHref, totalsUnavailable = false, notesUnavailable = false, batches, batchesUnavailable=false }: {
  totals: Record<string, number>; notes: OverviewNote[]; month: string; notesHref: string;
  totalsUnavailable?: boolean; notesUnavailable?: boolean; batches?:{id:string;origin:string;environment:string;created_at:string;total:number;authorized:number;running:number;attention:number;fileName?:string|null}[]; batchesUnavailable?:boolean;
}) {
  const summary = overviewSummary(totals, notes, month);
  const maxCents = summary.months.reduce((max, item) => item.cents > max ? item.cents : max, 1n);
  return <div className="overview-dashboard">
    <div className="overview-scope"><span>Visão geral · todos os ambientes</span><Link href={notesHref} prefetch={false} className="btn btn--secondary">Histórico <ArrowRight size={14} aria-hidden="true"/></Link></div>
    {totalsUnavailable ? <p className="save-notice" role="status">O resumo está temporariamente indisponível. Atualize a página para tentar novamente.</p> :
      <dl className="overview-metrics" aria-label="Situação das notas da empresa">
        {summary.groups.slice(0, 3).map(group => <div key={group.label}>
          <dt><span className="overview-dot" data-tone={group.tone} /><span>{group.label}</span></dt>
          <dd>{group.value.toLocaleString("pt-BR")}</dd>
          <span className="overview-metric-help">{group.tone==="success"?"Notas concluídas":group.tone==="info"?"Aguardando conclusão":"Requerem revisão"}</span>
        </div>)}
      </dl>}
    <div className="overview-charts">
      <section className="overview-chart" aria-labelledby="overview-values-title">
        <header><div><h2 id="overview-values-title">Valor por competência</h2><p>Últimos seis meses · produção</p></div>
          {!notesUnavailable && <strong className="overview-chart-total">{money(summary.recentCents)}</strong>}
        </header>
        {notesUnavailable ? <p className="overview-empty-chart">Não foi possível carregar os valores. Tente novamente em instantes.</p> :
          <><div className="overview-bars" role="img" aria-label={summary.months.map(item => `${item.key}: ${money(item.cents)}, ${item.count} notas`).join(". ")}>
            {summary.months.map(item => <div className="overview-bar-column" key={item.key} title={`${item.key} · ${money(item.cents)}`} aria-hidden="true">
              <span className="overview-bar-value">{money(item.cents).replace("R$ ", "")}</span>
              <div className="overview-bar-track"><span className="overview-bar" style={{ height: `${Number(item.cents * 10000n / maxCents) / 100}%` }} /></div>
              <span className="overview-bar-month">{item.label}</span>
            </div>)}
          </div><p className="overview-chart-caption">Valores autorizados em produção entre as últimas {overviewSampleSize} emissões, por competência.</p></>}
      </section>
      <section className="overview-chart overview-batches" aria-labelledby="overview-status-title">
        <header><div><h2 id="overview-status-title">Últimos lotes</h2></div><Link className="text-link" prefetch={false} href={notesHref}>Ver todos <ArrowRight size={14} aria-hidden="true"/></Link></header>
        {batchesUnavailable?<p className="field-hint">Não foi possível carregar os lotes agora.</p>:batches?.length?batches.map(batch=>{
          const pending=batch.running;
          const attention=batch.attention>0;
          const authorized=batch.total>0&&batch.authorized===batch.total;
          return <Link key={batch.id} className="overview-batch-row" prefetch={false} href={`/painel/notas/lotes/${batch.id}`}><span className="overview-batch-symbol"><FileSpreadsheet size={18} aria-hidden="true"/></span><span><strong title={batch.fileName??undefined}>{batch.origin==='standalone'?'Nota avulsa':batch.fileName??'Emissão em lote'}</strong><small>{batch.total} {batch.total===1?'nota':'notas'} · {new Intl.DateTimeFormat('pt-BR',{day:'numeric',month:'short',timeZone:'America/Sao_Paulo'}).format(new Date(batch.created_at))} · {batch.environment==='production'?'Produção':'Homologação'}</small><span className="small-status" data-tone={attention?'warning':pending?'info':authorized?'success':'neutral'}>{attention?'Precisa de atenção':pending?'Em andamento':authorized?'Autorizadas':'Finalizado'}</span></span><ArrowRight size={14} aria-hidden="true"/></Link>;
        }):<p className="overview-batches-empty">Seus lotes aparecerão aqui depois da primeira preparação.</p>}
      </section>
    </div>
    <section className="overview-recent" aria-labelledby="overview-recent-title">
      <div className="overview-recent-heading"><h2 id="overview-recent-title">Notas recentes</h2>
        <Link className="text-link" href={notesHref} prefetch={false}>Ver todas <ArrowRight size={15} aria-hidden="true" /></Link>
      </div>
      {notesUnavailable ? <p className="save-notice" role="status">As notas recentes estão temporariamente indisponíveis.</p> : notes.length ?
        <div className="overview-table-scroll" role="region" aria-label="Notas recentes" tabIndex={0}>
          <table className="overview-table">
            <thead><tr><th scope="col">Tomador</th><th scope="col">Competência</th><th scope="col">Situação</th><th scope="col">Valor</th></tr></thead>
            <tbody>{notes.slice(0, 5).map(note => <tr key={note.id}>
              <th scope="row">{note.recipient.legalName}</th>
              <td>{note.competence_date.split("-").reverse().join("/")}</td>
              <td><span className="fiscal-status" data-status={note.status}>{operationStatus(note)}</span></td>
              <td>{formatFiscalBrl(note.amount)}</td>
            </tr>)}</tbody>
          </table>
        </div> : <EmptyState icon={<FileText size={22} aria-hidden="true" />} title="Sua primeira emissão começa aqui">
          Importe o relatório da Shopee para preparar as notas. As emissões aparecerão neste histórico.
        </EmptyState>}
    </section>
  </div>;
}
