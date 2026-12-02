import "server-only";
import { cache } from "react";
import { requireWorkspace } from "@/lib/tenancy-server";

// React's request cache deduplicates layout/review reads. Never cache tenant data
// across requests or trust an import id without the session ownership filter.
export const getOwnedReviewReport = cache(async (id: string) => {
  const { client, context } = await requireWorkspace();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const result = await client.from("report_imports")
    .select("id,company_id,file_name,file_sha256,parsed_payload,status")
    .eq("id", id).eq("tenant_id", context.tenantId).maybeSingle();
  return result.error ? null : result.data;
});
