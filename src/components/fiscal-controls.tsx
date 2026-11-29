"use client";
import { ActionLabel } from "@/components/action-label";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { enqueueReport, manageOperation, resumeBatch, type FiscalActionState } from "@/app/painel/notas/actions";

export function FiscalControls({ operationId, batchId, reviewId, sha256, status, transmitCount = 0 }: {
  operationId?: string; batchId?: string; reviewId?: string; sha256?: string; status?: string; transmitCount?: number;
}) {
  const [pending, start] = useTransition(), [result, setResult] = useState<FiscalActionState>({});
  const router = useRouter();
  const run = (action: () => Promise<FiscalActionState>) => start(async () => {
    try { const next = await action(); setResult(next); if (next.id) router.push(`/painel/notas/lotes/${next.id}`); else router.refresh(); }
    catch { setResult({ error: "Não foi possível confirmar a ação. Atualize o histórico antes de repetir." }); router.refresh(); }
  });
  return <div className="fiscal-controls">
    {batchId && <button className="btn btn--secondary" type="button" disabled={pending} aria-busy={pending} onClick={() => run(() => resumeBatch(batchId))}><ActionLabel pending={pending} idle="Retomar processamento do lote" busy="Retomando processamento…" /></button>}
    {reviewId && sha256 && <button className="btn btn--primary" type="button" disabled={pending} aria-busy={pending} onClick={() => run(() => enqueueReport(reviewId, sha256, crypto.randomUUID()))}><ActionLabel pending={pending} idle="Colocar lote na fila de homologação" busy="Preparando lote…" /></button>}
    {operationId && ["blocked", "intervention", "uncertain"].includes(status ?? "") && <button className="btn btn--secondary" type="button" disabled={pending} aria-busy={pending} onClick={() => run(() => manageOperation(operationId, "resume"))}><ActionLabel pending={pending} idle={transmitCount ? "Consultar novamente" : "Retomar preparação"} busy={transmitCount ? "Consultando…" : "Retomando…"} /></button>}
    {operationId && transmitCount === 0 && ["queued", "blocked", "preparing", "intervention"].includes(status ?? "") && <button className="btn btn--secondary" type="button" disabled={pending} aria-busy={pending} onClick={() => run(() => manageOperation(operationId, "cancel"))}><ActionLabel pending={pending} idle="Cancelar preparação" busy="Cancelando…" /></button>}
    {result.error && <p className="form-error" role="alert">{result.error}</p>}{result.success && <p className="save-notice" role="status">{result.success}</p>}
  </div>;
}
