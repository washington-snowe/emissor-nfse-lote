"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { verifyProduction } from "@/app/painel/importacoes/production-actions";
import { ActionLabel } from "@/components/action-label";
import { useWorkspaceNavigationPending } from "@/components/workspace-navigation-pending";

export function ProductionAccessCheck({ companyId, onVerified }: { companyId: string; onVerified: () => Promise<void> }) {
  const [result, setResult] = useState<{ verified: boolean; message: string }>();
  const [pending, start] = useTransition();
  const generation = useRef(0);
  const navigationPending = useWorkspaceNavigationPending();
  const run = useCallback(() => start(async () => {
    const ticket = ++generation.current;
    try {
      const next = await verifyProduction(companyId);
      if (ticket !== generation.current || navigationPending?.current) return;
      setResult(next);
      if (next.verified) await onVerified();
    } catch {
      if (ticket === generation.current && !navigationPending?.current)
        setResult({ verified: false, message: "Não foi possível concluir a consulta à produção. Tente novamente." });
    }
  }), [companyId, onVerified, navigationPending]);
  // Run once per company/mount. Callback changes after verification must not repeat the probe.
  const runRef = useRef(run);
  useEffect(() => { runRef.current = run; }, [run]);
  useEffect(() => {
    const requests = generation;
    runRef.current();
    return () => { requests.current++; };
  }, [companyId]);
  return <section className="save-notice"><h3>Acesso à produção</h3>
    <p role="status">{pending ? "Conferindo o A1, a SEFIN e o gerador do DANFS-e. Esta consulta não emite notas." : result?.message ?? "A verificação começa automaticamente."}</p>
    <button className="btn btn--secondary" type="button" disabled={pending} aria-busy={pending} onClick={run}>
      <ActionLabel pending={pending} idle="Verificar produção novamente" busy="Verificando produção…" />
    </button>
  </section>;
}
