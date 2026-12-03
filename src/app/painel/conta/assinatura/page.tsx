import {issuanceAccess} from "@/lib/issuance-access";
import { PageHeader } from "@/components/page-header";
import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { FiscalRefresh } from "@/components/fiscal-refresh";
import { WorkspaceShell } from "@/components/workspace";
import { SubscriptionPlans, ManageSubscription } from "@/components/subscription-plans";
import { requireWorkspace } from "@/lib/tenancy-server";
import { stripeConfig } from "@/lib/billing/stripe-http";
import { createAdminClient } from "@/lib/supabase/admin";
import { plans, money, cadenceLabels, type StoredCadence } from "@/lib/billing/catalog";
import { stripeUrl } from "@/lib/billing/stripe-contract";
import { readPlanSelection } from "@/lib/billing/plan-selection";
export const metadata:Metadata={title:"Assinatura"};
export const maxDuration=60;
const labels:Record<string,string>={active:"Ativa",trialing:"Período de avaliação",past_due:"Pagamento pendente",canceled:"Cancelada",unpaid:"Pagamento não concluído",incomplete:"Aguardando pagamento",incomplete_expired:"Pagamento expirado",paused:"Pausada"};
type Subscription={id:string;plan_code:string;cadence:StoredCadence;status:string;period_end:string;cancel_at_period_end:boolean};
type Payment={id:string;status:string;paid_cents:string;refunded_cents:string;created_at:string;hosted_url:string|null};
export const dynamic = "force-dynamic";

export default async function SubscriptionPage({searchParams}:{searchParams:Promise<{retorno?:string;plano?:string;ciclo?:string}>}) {
 const {client}=await requireWorkspace(), config=stripeConfig(), {retorno,plano,ciclo}=await searchParams;
 const [summary, credits, access] = await Promise.all([
  client.rpc("billing_account_summary", { p_live: config?.live ?? false }),
  client.rpc("rex_note_credit_balance"),
  issuanceAccess(),
 ]);
 const data=summary.data as {subscriptions?:Subscription[];payments?:Payment[];homologation_authorizations?:number;billable_authorizations?:number;overage_notes?:number}|null;
 const active=data?.subscriptions?.find(item=>!["canceled","incomplete_expired"].includes(item.status));
 const current=active??data?.subscriptions?.[0];
 const plan=plans.find(item=>item.code===current?.plan_code), ready=Boolean(config?.webhook && createAdminClient() && !summary.error && access.available);
 const date=(value:string)=>new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeZone:"America/Sao_Paulo"}).format(new Date(value));
 return <WorkspaceShell active="subscription"><div className="dashboard-content company-page"><PageHeader title="Assinatura" description="Consulte o plano, o consumo de notas e os pagamentos da sua conta." />
 {!access.available ? <p className="save-notice">Não foi possível conferir o acesso da conta agora. Atualize a página para tentar novamente.</p> : access.unlimited ? <p className="save-notice">Conta proprietária · emissão sem limite de quantidade e sem cobrança por nota.</p> : !access.allowed && <p className="save-notice">Para usar o RexNotas e emitir notas, escolha um plano e conclua o pagamento. O acesso será liberado após a confirmação da Stripe.</p>}
 {config && !config.live && <p className="save-notice">Pagamentos em modo de teste da Stripe. Nenhuma cobrança real é feita neste modo.</p>}
 {retorno==="sucesso" && <p className="save-notice">Pagamento enviado para confirmação. O status abaixo será atualizado após a confirmação da Stripe.</p>}
 {retorno==="cancelado" && <p className="save-notice">Você voltou do checkout. Confira o status da assinatura antes de iniciar outra contratação.</p>}
 <FiscalRefresh waiting={retorno === "sucesso" && (!current || current.status === "incomplete" || !data?.payments?.some(payment => payment.status === "paid"))} />
 {summary.error ? <p className="save-notice">O histórico de assinaturas está aguardando configuração.</p> : <section className="account-section"><h2>{access.unlimited ? "Emissão ilimitada" : plan?.name??(current ? "Assinatura anterior" : "Sem assinatura contratada")}</h2>{current && <><p>{labels[current.status]??"Em atualização"} · {cadenceLabels[current.cadence]}</p><p>{current.cancel_at_period_end ? "Cancelamento agendado para" : "Fim do período atual"}: {date(current.period_end)}</p><ManageSubscription request={randomUUID()} ready={ready} /></>}
 <dl className="report-totals">{!access.unlimited && !credits.error && Number(credits.data) > 0 && <div><dt>Créditos de notas gratuitas</dt><dd>{Number(credits.data).toLocaleString("pt-BR")}</dd></div>}<div><dt>{access.unlimited ? "Limite de emissão" : "Notas faturáveis no mês da assinatura"}</dt><dd>{access.unlimited ? "Ilimitado" : <>{data?.billable_authorizations??0}{plan ? ` / ${plan.includedNotes.toLocaleString("pt-BR")}`:""}</>}</dd></div><div><dt>Autorizações em homologação · não faturadas</dt><dd>{data?.homologation_authorizations??0}</dd></div></dl></section>}
 {!access.unlimited && <SubscriptionPlans ready={ready} request={randomUUID()} currentPlan={active?.plan_code} currentCadence={active?.cadence} currentStatus={active?.status} selection={readPlanSelection(plano,ciclo)}/>}
 <section className="account-section"><h2>Histórico de pagamentos</h2>{data?.payments?.length ? <div className="company-list">{data.payments.map(payment=><article className="company-card" key={payment.id}><div><h3>{money(payment.paid_cents)}</h3><p>{date(payment.created_at)} · {payment.status==="paid" ? "Pago" : payment.status==="open" ? "Em aberto" : payment.status==="void" ? "Anulado" : "Em atualização"}</p>{BigInt(payment.refunded_cents)>0n && <p>Estornado: {money(payment.refunded_cents)}</p>}</div>{stripeUrl(payment.hosted_url,"invoice") && <a className="text-link" href={payment.hosted_url!} target="_blank" rel="noopener noreferrer">Ver fatura na Stripe</a>}</article>)}</div>:<p>Nenhum pagamento registrado.</p>}</section>
 </div></WorkspaceShell>;
}
