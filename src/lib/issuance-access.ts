import "server-only";
import {cache} from "react";
import {requireWorkspace} from "@/lib/tenancy-server";
export const issuanceAccess = cache(async () => {
 const {client}=await requireWorkspace();
 const {data,error}=await client.rpc("rex_issuance_access");
 return {available:!error,allowed:!error&&data?.allowed===true,unlimited:!error&&data?.unlimited===true};
});
