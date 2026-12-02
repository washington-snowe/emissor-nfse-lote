'use client';
import { ActionLabel } from "@/components/action-label";
import {useActionState} from 'react';
import {enableBatchEmails,retryInvoiceEmail} from '@/app/painel/notas/email-actions';
export function InvoiceEmailControls({batchId,deliveryId,needsEmail=false,environment='homologation'}:{batchId?:string;deliveryId?:string;needsEmail?:boolean;environment?:'homologation'|'production'}){
 const action=batchId?enableBatchEmails.bind(null,batchId):retryInvoiceEmail.bind(null,deliveryId!);
 const [state,submit,pending]=useActionState(action,{});
 return <form className="invoice-email-controls" action={submit}>{needsEmail&&<label className="field">E-mail correto deste vendedor<input name="destination" type="email" required maxLength={254}/></label>}<button className="btn btn--secondary" disabled={pending} aria-busy={pending}><ActionLabel pending={pending} idle={batchId?(environment==='production'?'Preparar entrega de e-mails':'Preparar entrega de e-mails em homologação'):'Tentar entregar novamente'} busy={'Preparando e-mails…'} /></button>{state.error&&<p role="alert" className="form-error">{state.error}</p>}{state.success&&<p role="status" className="save-notice">{state.success}</p>}</form>;
}
