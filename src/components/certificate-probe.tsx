"use client";
import { ActionLabel } from "@/components/action-label";
import { useState, useTransition } from "react";
import Link from "next/link";
import { probeCertificate, type CertificateState } from "@/app/painel/certificados/actions";
export function CertificateProbe({ id }: { id: string }) {
  const [pending,start]=useTransition();
  const [state,setState]=useState<CertificateState>({});
  const [copyStatus,setCopyStatus]=useState("");
  return <div><button className="btn btn--secondary" disabled={pending} onClick={()=>start(async()=>{
    setCopyStatus("");
    try { setState(await probeCertificate(id)); }
    catch { setState({error:"Não foi possível concluir a verificação. Tente novamente."}); }
  })} aria-busy={pending}><ActionLabel pending={pending} idle={"Verificar acesso à homologação"} busy={"Verificando acesso…"} /></button><p className={state.error ? "field-error" : "form-success"} role="status">{state.error ?? state.success}</p>{state.notice && <p className="field-hint" role="status">{state.notice}</p>}{state.profileHref && <Link className="text-link" href={state.profileHref}>Conferir dados fiscais</Link>}{state.details && <div><details><summary>Detalhes da verificação</summary><p className="field-hint" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{state.details}</p></details><button className="btn btn--secondary" type="button" onClick={async()=>{
    try { await navigator.clipboard.writeText(state.details!); setCopyStatus("Diagnóstico copiado."); }
    catch { setCopyStatus("Abra os detalhes da verificação para copiar o texto."); }
  }}>Copiar diagnóstico</button><p className="field-hint" role="status">{copyStatus}</p></div>}</div>;
}
