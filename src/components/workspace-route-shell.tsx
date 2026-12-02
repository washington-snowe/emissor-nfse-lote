"use client";

import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { WorkspaceNavigationPending } from "@/components/workspace-navigation-pending";
import { WorkspaceShell } from "@/components/workspace-shell";
import type { ComponentProps } from "react";
import { useCallback, useState, useRef, useEffect, useTransition } from "react";
import type { WorkspaceArea } from "@/lib/workspace-navigation";
import { WorkspacePageContext, type PageContext } from "@/components/workspace-page";

function routeArea(path: string, section: string | null): WorkspaceArea {
  if (path.startsWith("/painel/empresas")) {
    if (path.endsWith("/fiscal")) return section === "avancado" ? "advanced" : "service";
    return "companies";
  }
  if (path === "/painel/notas/nova") return "standalone";
  if (path.startsWith("/painel/notas")) return "invoices";
  if (path.startsWith("/painel/importacoes/historico")) return "history";
  if (path.startsWith("/painel/importacoes")) return "imports";
  if (path.startsWith("/painel/certificados")) return "certificates";
  if (path.startsWith("/painel/admin")) return "admin";
  const account: Record<string, WorkspaceArea> = {
    perfil: "profile", login: "login", assinatura: "subscription", indicacoes: "referrals",
  };
  return account[path.split("/")[3]] ?? "overview";
}

export function WorkspaceRouteShell(props: ComponentProps<typeof WorkspaceShell>) {
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const navigationPending = useRef(false);
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetched = useRef(new Map<string,number>());
  useEffect(() => () => { if(prefetchTimer.current)clearTimeout(prefetchTimer.current); }, []);
  const onPrefetch = useCallback((href: string) => {
    if(prefetchTimer.current)clearTimeout(prefetchTimer.current);
    for(const [key,at] of prefetched.current)if(Date.now()-at>30_000)prefetched.current.delete(key);
    if(prefetched.current.has(href)||prefetched.current.size>=8)return;
    // Warm only a deliberate hover/focus on read-only destinations, rather than
    // fetch every account page on mount. No database preference writes.
    prefetchTimer.current=setTimeout(()=>{
      if(navigationPending.current)return;
      prefetched.current.set(href,Date.now());router.prefetch(href);
    },100);
  },[router]);
  useEffect(() => { navigationPending.current = navigating; }, [navigating]);
  const onNavigate = useCallback((event: { preventDefault: () => void }, href: string) => {
    event.preventDefault();
    if(prefetchTimer.current)clearTimeout(prefetchTimer.current);
    navigationPending.current = true;
    startNavigation(() => router.push(href));
  }, [router]);
  const path = usePathname();
  const query = useSearchParams();
  const route = `${path}?${query.toString()}`;
  const [page, setPage] = useState<(PageContext & { route: string }) | null>(null);
  const update = useCallback((next: PageContext) => {
    setPage(previous => previous?.route === route && previous.active === next.active && previous.companyId === next.companyId
      ? previous : { ...next, route });
  }, [route]);
  const current = page?.route === route ? page : null;
  const companyPath = path.match(/^\/painel\/empresas\/([0-9a-f-]{36})(?:\/|$)/i)?.[1];
  return <WorkspaceNavigationPending value={navigationPending}><WorkspacePageContext value={update}>
    <WorkspaceShell {...props} onNavigate={onNavigate} onPrefetch={onPrefetch} active={current?.active ?? routeArea(path, query.get("secao"))}
      companyId={current?.companyId ?? companyPath ?? query.get("empresa") ?? props.companyId} />
  </WorkspacePageContext></WorkspaceNavigationPending>;
}
