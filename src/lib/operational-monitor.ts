import 'server-only';
import {createAdminClient} from '@/lib/supabase/admin';
import {emailConfig} from '@/lib/email/config';
import {sendInvoiceEmail} from '@/lib/email/providers';
import {getSiteOrigin} from '@/lib/config';
import {stripeConfig,stripeGet} from '@/lib/billing/stripe-http';
import {alertLabels} from '@/lib/operational-alerts';
export async function monitorOperations(){
 const admin=createAdminClient();if(!admin)throw Error('Monitor unavailable');
 const deadline=Date.now()+45000;
 if(stripeConfig()?.live){
  const candidate=await admin.rpc('operational_payment_check');
  if(!candidate.error&&candidate.data){const p=candidate.data;
   try{const session=await stripeGet('/checkout/sessions/'+encodeURIComponent(p.session));
    if(session.id===p.session&&session.livemode===true&&session.customer===p.customer){
     await admin.rpc('finish_operational_payment_check',{p_tenant:p.tenant,p_session:p.session,p_paid:session.status==='complete'&&session.payment_status==='paid'&&Number(session.amount_total)>0});
    }
   }catch{/* Preserve prior evidence; a failed Stripe read does not grant access or resolve an alert. */}
  }
 }
 const scan=await admin.rpc('scan_operational_alerts');if(scan.error)throw Error('Monitor schema unavailable');
 const config=emailConfig(process.env),origin=getSiteOrigin(process.env);
 if(!config.enabled||!origin)return; // Incidents remain available in the admin panel.
 for(let i=0;i<1&&deadline-Date.now()>25000;i++){
 const claim=await admin.rpc('claim_operational_alert');if(claim.error)throw Error('Monitor claim unavailable');const job=claim.data;if(!job)break;
 let outcome='refused';
 try{
  for(const provider of config.providers){
   if(deadline-Date.now()<25000)break;
   const sent=await sendInvoiceEmail(provider,{from:config.sender!,to:job.recipient,subject:'RexNotas · alerta operacional',text:`${alertLabels[job.kind]??'Ocorrência operacional'}\nOcorrências: ${job.total}.\nConfira o painel administrativo: ${origin}/painel/admin\nEste aviso não transmite notas, não repete e-mails de clientes e não realiza cobranças.`},process.env);
   if(sent.outcome==='accepted'){outcome='accepted';break;}
   if(sent.outcome==='network_uncertain'){outcome='uncertain';break;}
  }
 }catch{outcome='uncertain';}
 const finish=await admin.rpc('finish_operational_alert',{p_kind:job.kind,p_token:job.token,p_outcome:outcome});
 if(finish.error||finish.data!==true)throw Error('Monitor acknowledgement unavailable');
 }
}
