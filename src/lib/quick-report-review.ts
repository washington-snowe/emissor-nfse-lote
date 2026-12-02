import "server-only";
import shopee from "../../integrations/marketplaces/shopee-recipient.json";
import {getOwnedReviewReport} from "@/lib/report-review-data";
import {requireWorkspace} from "@/lib/tenancy-server";
import {ensureAutomaticFiscalSetup} from "@/lib/automatic-fiscal-setup";
import {validatePersistedReport} from "@/lib/persisted-report";
import {parseFiscalProfile} from "@/lib/nfse/profile";
import {previewReadyFiscalReview,readReviewSnapshot,reviewCandidates,cleanFiscalPerson,type ReviewIssue} from "@/lib/nfse/review";
import {quickReviewDefaults,quickReviewDigest,type QuickReviewInput,type QuickReviewData} from "@/lib/nfse/quick-review";
import {repairInitialMeiValidity} from "@/lib/profile-validity-server";
import {canExtendProfileValidity} from "@/lib/nfse/profile-validity";
import {todayInBrazil} from "@/lib/nfse/standalone";
import {reviewIssueMessage} from "@/lib/nfse/review-feedback";
import {sellerEmailRoute} from "@/lib/email/routing";
import {emailConfig} from "@/lib/email/config";
import {selectedFiscalEnvironment,fiscalEnvironmentEnabled} from '@/lib/nfse/environment';

export async function loadQuickReportReview(importId:string,input?:QuickReviewInput,repairValidity=true) {
  const {client,context}=await requireWorkspace();
  if(!/^[0-9a-f-]{36}$/i.test(importId))return null;
  const reportRow=await getOwnedReviewReport(importId);
  if(!reportRow||reportRow.status!=="parsed")return null;
  const report=validatePersistedReport(reportRow.parsed_payload,reportRow.file_sha256);
  if(!report)return null;
  const profileQuery=()=>client.from("company_fiscal_profiles").select("id,version,configuration,configuration_sha256,valid_from,evidence_reference,created_at").eq("company_id",reportRow.company_id).eq("tenant_id",context.tenantId).order("version",{ascending:false}).limit(1).maybeSingle();
  const environment=selectedFiscalEnvironment(process.env);
  const [company,initialProfile,review,selection,initialProduction]=await Promise.all([
    client.from("companies").select("id,legal_name,cnpj,tax_regime,address,opened_on").eq("id",reportRow.company_id).eq("tenant_id",context.tenantId).maybeSingle(),
    profileQuery(),
    client.from("report_reviews").select("id,profile_id,version,snapshot,snapshot_sha256").eq("import_id",importId).eq("tenant_id",context.tenantId).order("version",{ascending:false}).limit(1).maybeSingle(),
    client.rpc("report_emission_context", { p_import: importId, p_environment: environment }),
    environment==='production'?client.rpc('production_report_status',{p_company:reportRow.company_id}):Promise.resolve(null),
  ]);
  if(company.error||!company.data||initialProfile.error||review.error)return null;
  let current=initialProfile.data,production=initialProduction;
  let profileChanged=false;
  if(!current){
    await ensureAutomaticFiscalSetup(reportRow.company_id).catch(()=>undefined);
    const initialized=await profileQuery();
    if(initialized.error||!initialized.data)return null;
    current=initialized.data;profileChanged=true;
  }
  const previous=review.data&&review.data.profile_id===current.id ? readReviewSnapshot(review.data.snapshot,importId,reportRow.file_sha256)??undefined:undefined;
  const fields=input??quickReviewDefaults(report,cleanFiscalPerson(shopee.recipient),previous);
  if(repairValidity&&await repairInitialMeiValidity(company.data,current,fields.competenceDate)){
    const updated=await profileQuery();if(updated.error||!updated.data)return null;current=updated.data;profileChanged=true;
  }
  const profile=parseFiscalProfile(current.configuration,company.data.cnpj,company.data.tax_regime);
  if(!profile)return null;
  if(profileChanged&&environment==='production')production=await client.rpc('production_report_status',{p_company:company.data.id});
  const binding={environment,companyId:company.data.id,issuerCnpj:company.data.cnpj,importId,profileId:current.id,profileSha256:current.configuration_sha256,profileVersion:current.version,profile};
  const partialAvailable = !selection.error && selection.data?.available === true;
  const preparedRows = new Set<number>(partialAvailable && Array.isArray(selection.data.preparedRows) ? selection.data.preparedRows.filter((row: unknown): row is number => Number.isSafeInteger(row)) : []);
  const email = emailConfig(process.env);
  const blockedRows = new Map<number, ReviewIssue>();
  let generated = previewReadyFiscalReview(report,fields,binding,preparedRows);
  if (environment === "production" && email.enabled && generated.snapshot) {
    for (const group of generated.snapshot.groups) if (!sellerEmailRoute(report, group).email) {
      for (const row of group.sourceRows) blockedRows.set(row, { code: "invalid_delivery", row });
    }
    if (blockedRows.size) generated = previewReadyFiscalReview(report,fields,binding,preparedRows,blockedRows);
  }
  const dateBlocked=Boolean(generated.snapshot&&generated.snapshot.competenceDate<current.valid_from);
  const displayDate=(value:string)=>value.split("-").reverse().join("/");
  const error=dateBlocked ? `O lote usa a competência ${displayDate(fields.competenceDate)}, mas o perfil está configurado a partir de ${displayDate(current.valid_from)}. Ajuste a vigência do perfil se os mesmos parâmetros já se aplicavam nessa competência.` :
    generated.issues.some(issue=>issue.code==="row_limit") ? "O relatório está salvo, mas a revisão fiscal atende até 500 linhas. Nenhuma linha foi descartada." :
    generated.snapshot?.selectionVersion && !partialAvailable ? "A emissão parcial está aguardando a atualização do banco. As linhas permanecem salvas." :
    !generated.snapshot && preparedRows.size === report.review.rows.length ? "Todas as linhas deste relatório já possuem notas preparadas. Acompanhe o resultado em Notas." :
    !generated.snapshot && generated.issues.length ? `Nenhuma nota está pronta. ${reviewIssueMessage(generated.issues[0])}${generated.issues[0].row ? ` Linha ${generated.issues[0].row}.` : ""}` : undefined;
  const candidates=reviewCandidates(report,previous).map(candidate=>{
    const override=fields.recipients.find(row=>row.row===candidate.row);
    return {...candidate,person:override?.person??candidate.person,foreignAmount:override?.foreignAmount??candidate.foreignAmount};
  });
  const routes=generated.snapshot?.groups.map(group=>sellerEmailRoute(report,group))??[];
  const productionReady=!production?.error&&production?.data?.ready===true&&production?.data?.danfseSource==='local_nt008';
  const deliveryError=environment==='production'&&(!email.enabled||routes.some(route=>!route.email))?'Confira a configuração de e-mail e o endereço de cada vendedor antes da emissão real.':undefined;
  const data:QuickReviewData={importId,companyId:company.data.id,input:fields,candidates,preview:generated.snapshot,digest:!error&&!deliveryError&&generated.snapshot&&(environment==='homologation'||productionReady)?quickReviewDigest(generated.snapshot,environment):undefined,
    preparedRows:[...preparedRows],partialAvailable,environment,production:environment==='production'?{ready:productionReady}:undefined,
    version:review.data?.version??0,error:error??deliveryError,issues:generated.issues,foreignForAll:Boolean(profile.serviceCountry)||profile.issTaxation==="3",currency:profile.foreignTrade?.currency,needsIntermediary:profile.issWithholding==="3",transmissionEnabled:fiscalEnvironmentEnabled(environment,process.env),
    validityAdjustment:dateBlocked&&generated.snapshot&&canExtendProfileValidity(company.data,current,fields.competenceDate,todayInBrazil())?{profileId:current.id,profileVersion:current.version,profileHash:current.configuration_sha256,currentFrom:current.valid_from,targetFrom:fields.competenceDate,previewDigest:quickReviewDigest(generated.snapshot,environment)}:undefined};
  data.emailDelivery={enabled:email.enabled,testOnly:environment==='homologation',routes};
  return {data,report,binding,preparedRows,blockedRows,previous:review.data,current,company:company.data};
}
