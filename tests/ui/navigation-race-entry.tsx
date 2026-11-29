import { createRoot } from "react-dom/client";
import { useRef, useState } from "react";
import { WorkspaceNavigationPending } from "../../src/components/workspace-navigation-pending";
import { ProductionAccessCheck } from "../../src/components/production-access-check";
import { ReportPreview } from "../../src/components/report-preview";
import { ImportProcessingRefresh } from "../../src/components/import-processing-refresh";
import { AutomaticCertificateStatus } from "../../src/components/automatic-certificate-status";
import "./navigation-race-actions";

window.workflowUiTest = { calls: 0, companyId: "", fileSize: 0, passwordLength: 0 };
window.navigationRace = { verified: 0 };
function Fixture() {
  const pending = useRef(false);
  const [visible, setVisible] = useState(true);
  const screen = new URLSearchParams(location.search).get("screen");
  return <WorkspaceNavigationPending value={pending}>
    <button onClick={() => { pending.current = true; }}>Navegar</button>
    <button onClick={() => { pending.current = false; }}>Retomar</button>
    <button onClick={() => { setVisible(false); }}>Desmontar</button>
    {visible && (screen === "production" ? <ProductionAccessCheck companyId="00000000-0000-4000-8000-000000000001" onVerified={async () => { window.navigationRace.verified++; }} /> :
      screen === "report" ? <ReportPreview companies={[{ id: "test-company", cnpj: "11222333000181", legal_name: "Empresa sintética" }]} automaticUpload saveAction={async () => {
        await new Promise<void>(resolve => { window.navigationRace.release = resolve; });
        return { id: "saved-synthetic-report" };
      }} /> : <><ImportProcessingRefresh /><AutomaticCertificateStatus verification={{ status: "checking", next_attempt: null, updated_at: "2026-11-29T12:00:00Z", result_code: null, http_status: null, verified_at: null }} /></>)}
  </WorkspaceNavigationPending>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
