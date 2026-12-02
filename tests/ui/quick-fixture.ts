import type {QuickReviewInput,QuickReviewData} from "../../src/lib/nfse/quick-review";
// UI fixtures only; this is not a persisted/official fiscal preview.
export function quickUiData(input?:QuickReviewInput,production=false):QuickReviewData {
  const person={kind:"cnpj" as const,country:"BR",document:"11444777000161",legalName:"Tomador sintético Shopee"};
  const fields:QuickReviewInput=input??{competenceDate:"2026-10-31",commissionType:"Comissões sintéticas Shopee",evidenceReference:"Modelo sintético para teste",recipientChoice:"single_recipient",grouping:"per_row",commonRecipient:person,recipients:[]};
  const groups=["1.10","2.20","3.30","4.40"].map((amount,i)=>({sourceRows:[i+2],sourceClaims:[String(i).repeat(64)],amount,recipient:fields.recipientChoice==="reported_sellers"?fields.recipients.find(row=>row.row===i+2)?.person??person:fields.commonRecipient??person,allocations:[{row:i+2,amount}]}));
  return {environment:production?'production':'homologation',production:production?{ready:true}:undefined,...(production?{emailDelivery:{enabled:true,testOnly:false,routes:groups.map((_,i)=>({email:'seller-'+(i+2)+'@example.com',name:'Vendedor sintético'}))}}:{}),importId:"test-import",companyId:"test-company-a",input:fields,version:0,candidates:groups.map((g,i)=>({row:i+2,storeName:`Loja sintética ${i}`,referencePeriod:"2026-10",amount:g.amount,person:g.recipient,foreignAmount:fields.recipients.find(row=>row.row===i+2)?.foreignAmount})),digest:(input?"b":"a").repeat(64),foreignForAll:false,needsIntermediary:false,transmissionEnabled:true,
    preview:{contractVersion:1,environment:production?"production":"homologation",companyId:"test-company-a",issuerCnpj:"11222333000181",importId:"test-import",fileSha256:"a".repeat(64),profileId:"test-profile",profileSha256:"b".repeat(64),profileVersion:1,competenceDate:fields.competenceDate,commissionType:fields.commissionType,evidenceReference:fields.evidenceReference,recipientRoleConfirmed:false,recipientChoice:fields.recipientChoice as "single_recipient"|"reported_sellers",grouping:fields.grouping as "per_row"|"same_recipient",sourceRows:4,currency:"BRL",total:"11.00",groups:fields.grouping==="same_recipient"?[{...groups[0],sourceRows:[2,3,4,5],sourceClaims:groups.flatMap(g=>g.sourceClaims),amount:"11.00",allocations:groups.flatMap(g=>g.allocations)}]:groups}};
}

export function partialUiData(input?: QuickReviewInput): QuickReviewData {
  const data=quickUiData(input);
  if(!input){data.input.recipientChoice='reported_sellers';data.input.recipients=data.candidates.map(c=>({row:c.row,person:c.person as import('../../src/lib/nfse/dps').FiscalPerson,foreignAmount:c.row===4?'3.30':undefined}));data.input.recipients[2].person={kind:'foreign',document:'SYNTHETIC-NIF',legalName:'Tomador sintético exterior',country:'CN'};}
  const fields=data.input;
  data.candidates=data.candidates.map(c=>({...c,person:fields.recipients.find(r=>r.row===c.row)?.person??c.person,foreignAmount:c.row===4?'3.30':undefined}));
  const missing=data.candidates.filter(c=>c.row!==5&&c.person.kind==='foreign'&&!c.person.address);
  data.issues=missing.map(c=>({row:c.row,code:'invalid_fiscal_row',field:'recipient.foreign_address'}));
  data.preparedRows=[5];data.partialAvailable=true;data.currency='986';
  if(data.preview){
    data.preview.groups=data.preview.groups.filter(g=>!data.preparedRows!.includes(g.sourceRows[0])&&!missing.some(c=>c.row===g.sourceRows[0])).map(g=>({...g,recipient:fields.recipients.find(r=>r.row===g.sourceRows[0])?.person??g.recipient}));
    data.preview.selectionVersion=1;data.preview.deferredRows=missing.map(c=>c.row);data.preview.previouslyPreparedRows=[5];data.preview.recipientChoice='reported_sellers';
    data.preview.total=missing.length?'3.30':'6.60';
  }
  return data;
}
