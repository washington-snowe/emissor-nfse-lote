'use client';
import { ActionLabel } from "@/components/action-label";
import {useActionState} from 'react';
import {retryInvoiceEmail} from '@/app/painel/notas/email-actions';
export function InvoiceEmailControls({deliveryId,needsEmail=false}:{deliveryId:string;needsEmail?:boolean}){
 const action=retryInvoiceEmail.bind(null,deliveryId);
 const [state,submit,pending]=useActionState(action,{});
 return <form className="invoice-email-controls" action={submit}>{needsEmail&&<label className="field">E-mail correto deste vendedor<input name="destination" type="email" required maxLength={254}/></label>}<button className="btn btn--secondary" disabled={pending} aria-busy={pending}><ActionLabel pending={pending} idle="Tentar entregar novamente" busy={'Preparando e-mails…'} /></button>{state.error&&<p role="alert" className="form-error">{state.error}</p>}{state.success&&<p role="status" className="save-notice">{state.success}</p>}</form>;
}
