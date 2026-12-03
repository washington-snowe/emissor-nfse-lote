"use client";
import { useWorkspaceNavigationPending } from "@/components/workspace-navigation-pending";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ActionLabel } from "@/components/action-label";
export function FiscalRefresh({ waiting,continuous=false }: { waiting: boolean;continuous?:boolean }) {
  const navigationPending = useWorkspaceNavigationPending();
  const router = useRouter(), [pending, start] = useTransition(), [round, setRound] = useState(0);
  useEffect(() => {
    if (!waiting || pending || (!continuous && round >= 8)) return;
    const timer = setTimeout(() => { if (document.visibilityState === "visible" && !navigationPending?.current) { start(() => { router.refresh(); setRound(value => value + 1); }); } else if(continuous){setRound(value=>value+1);} }, continuous&&round>=8?30000:8000);
    return () => clearTimeout(timer);
  }, [waiting, pending, round, router, navigationPending,continuous]);
  return <button className="btn btn--secondary" disabled={pending} aria-busy={pending} type="button" onClick={() => start(() => { setRound(0); router.refresh(); })}>
    <ActionLabel pending={pending} idle="Atualizar histórico" busy="Atualizando…" />
  </button>;
}
