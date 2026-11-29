"use client";
import { useWorkspaceNavigationPending } from "@/components/workspace-navigation-pending";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
export function ImportProcessingRefresh(){
  const navigationPending = useWorkspaceNavigationPending();
  const router=useRouter();
  useEffect(()=>{let count=0;const refresh=()=>{if(!document.hidden && !navigationPending?.current)router.refresh();};const timer=setInterval(()=>{refresh();if(++count>=20)clearInterval(timer);},6000);document.addEventListener("visibilitychange",refresh);return()=>{clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};},[router, navigationPending]);
  return <p className="field-hint" role="status">Estamos conferindo o relatório. A prévia aparecerá automaticamente nesta página.</p>;
}
