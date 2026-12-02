"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2, X } from "lucide-react";
import { archiveImport } from "@/app/painel/importacoes/actions";
import { ActionLabel } from "./action-label";

export function ArchiveImport({ id, fileName, historyHref, iconOnly = false }: { id: string; fileName: string; historyHref?: string; iconOnly?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const [pending, start] = useTransition(), [error, setError] = useState("");
  const router = useRouter();
  useEffect(() => { const element = dialog.current; return () => element?.close(); }, []);
  return <>
    <button ref={trigger} className={iconOnly ? "icon-button import-delete-trigger" : "btn btn--secondary"} type="button" aria-label={iconOnly ? `Excluir ${fileName} do histórico` : undefined}
      onClick={() => { setError(""); dialog.current?.showModal(); }}><Trash2 size={16} aria-hidden="true" />{!iconOnly && "Excluir importação"}</button>
    <dialog ref={dialog} className="quick-review-dialog import-delete-dialog" aria-label="Excluir importação salva" onCancel={event => { if (pending) event.preventDefault(); }} onClose={() => trigger.current?.focus()}>
      <header className="quick-review-dialog-header"><h2>Excluir do histórico?</h2><button className="icon-button" type="button" aria-label="Fechar exclusão" disabled={pending} onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button></header>
      <div className="quick-review-dialog-body"><p className="import-delete-name">{fileName}</p><p>A importação sai da sua lista de relatórios salvos. Notas já preparadas ou emitidas e seus documentos permanecem no histórico fiscal.</p><p className="field-hint">Esta ação não cancela notas nem interrompe um lote já autorizado. Se importar o mesmo arquivo novamente, a origem será recuperada sem duplicar suas notas.</p>{error && <p className="form-error" role="alert">{error}</p>}</div>
      <form className="import-delete-actions" onSubmit={event => { event.preventDefault(); start(async () => {
        try { const result = await archiveImport(id); if (result.error || result.success !== true) { setError(result.error ?? "A exclusão ainda não foi confirmada. Atualize o histórico antes de repetir."); return; } dialog.current?.close(); if (historyHref) router.push(historyHref); else router.refresh(); }
        catch { setError("Não foi possível confirmar a exclusão. Atualize o histórico antes de repetir."); }
      }); }}>
        <button className="btn btn--secondary" type="button" disabled={pending} onClick={() => dialog.current?.close()}>Manter importação</button>
        <button className="btn btn--primary" type="submit" disabled={pending} aria-busy={pending}><ActionLabel pending={pending} idle="Excluir do histórico" busy="Excluindo…" /></button>
      </form>
    </dialog>
  </>;
}
