import "server-only";
import { getSiteOrigin } from "@/lib/config";

// Keep request handlers light. Each task implementation loads only when its turn
// starts, after the action/POST response; no certificate/PDF engine on navigation.
export async function processQueuedWork(tenantId?: string, remaining = 500) {
  const relayDeadline = Date.now() + 55_000;
  const deadline = Date.now() + 45_000;
  const { processCertificateChecks } = await import("@/lib/certificate-check-jobs");
  const certificates = await processCertificateChecks(tenantId, deadline);
  let result = { processed: certificates.processed, available: certificates.available };
  if (!certificates.attempted) {
    const { processReportJobs } = await import("@/lib/report-jobs");
    const report = await processReportJobs(tenantId, 1);
    let billing = report;
    if (!report.processed) {
      const { processBillingUsage } = await import("@/lib/billing/usage-jobs");
      billing = await processBillingUsage(tenantId, deadline);
    }
    let fiscal = billing;
    if (!billing.processed) {
      const { processFiscalJobs } = await import("@/lib/fiscal-jobs");
      fiscal = await processFiscalJobs(tenantId, deadline, { concurrency: 2, maxJobs: Math.min(8, remaining) });
    }
    result = fiscal;
    if (!fiscal.processed) {
      const { processInvoiceEmails } = await import("@/lib/email/jobs");
      result = await processInvoiceEmails(tenantId, deadline);
    }
  }
  const origin = getSiteOrigin(process.env), secret = process.env.CRON_SECRET;
  // Preserve the relay invocation budget, independent of notes per wave.
  const next = remaining - 1;
  if (result.processed > 0 && next > 0 && origin && secret && secret.length >= 32 && relayDeadline - Date.now() > 1000) {
    // One final empty invocation ends the chain. Avoid four serial readiness
    // probes after every note and don't abandon continuation at the work cutoff.
    try {
      const response = await fetch(origin + "/api/jobs", {
        method: "POST", redirect: "error", cache: "no-store",
        signal: AbortSignal.timeout(Math.min(8000, relayDeadline - Date.now())),
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId: tenantId ?? null, remaining: next }),
      });
      if (!response.ok) {
        console.warn(JSON.stringify({event:"queue_continuation",outcome:"refused",http:response.status}));
        return { ...result, continued: false };
      }
      return { ...result, continued: true };
    } catch {
      // No tenant, URL, credential, payload or free-form exception in this event.
      console.warn(JSON.stringify({event:"queue_continuation",outcome:"unconfirmed"}));
      // Durable leases and Cron/manual recovery retain all remaining work.
    }
  }
  return { ...result, continued: false };
}
