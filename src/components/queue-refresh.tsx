"use client";
import { useWorkspaceNavigationPending } from "@/components/workspace-navigation-pending";
import { ActionLabel } from "@/components/action-label";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export function QueueRefresh({ waiting, retryAction }: { waiting: boolean; retryAction?: () => Promise<{ error?: string }> }) {
  const navigationPending = useWorkspaceNavigationPending();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!waiting) return;
    let checks = 0;
    const timer = setInterval(() => {
      if (!document.hidden && !navigationPending?.current) router.refresh();
      if (++checks >= 6) clearInterval(timer);
    }, 10_000);
    return () => clearInterval(timer);
  }, [waiting, router, navigationPending]);
  return <div className="report-back"><div className="report-actions">
    <button className="btn btn--secondary" disabled={pending} aria-busy={pending} onClick={() => start(() => router.refresh())}><ActionLabel pending={pending} idle="Atualizar resultado" busy="Atualizando resultado…" /></button>
    {waiting && retryAction && <button className="btn btn--primary" disabled={pending} onClick={() => start(async () => {
      setError("");
      try { const result = await retryAction(); setError(result.error ?? ""); router.refresh(); }
      catch { setError("Não foi possível solicitar o processamento. Tente novamente."); }
    })} aria-busy={pending}><ActionLabel pending={pending} idle={"Retomar processamento"} busy={"Solicitando…"} /></button>}
  </div><p className="field-error" role="alert">{error}</p></div>;
}
