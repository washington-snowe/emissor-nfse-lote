"use client";
import { ActionLabel } from "@/components/action-label";

import Link from "next/link";
import { useWorkspaceNavigationPending } from "@/components/workspace-navigation-pending";
import { FileControl } from "@/components/file-control";
import { formatCompanyDocument } from "@/lib/workspace-navigation";
import { ReportResults } from "@/components/report-results";
import { useEffect, useRef, useState } from "react";
import {useRouter} from "next/navigation";
import { FileSpreadsheet, LockKeyhole } from "lucide-react";
import { MAX_SHOPEE_CSV_BYTES } from "@/lib/imports";
import type { parseShopeeSellerCsv } from "@/lib/shopee-seller-csv";

type Company = { id: string; legal_name: string; cnpj: string };
type Preview = NonNullable<Awaited<ReturnType<typeof parseShopeeSellerCsv>>["data"]>;

const errorMessages = {
  file_size: "Escolha um CSV de até 512 KB que não esteja vazio.",
  invalid_encoding: "Este layout precisa estar em UTF-8. Exporte novamente o CSV da Shopee.",
  invalid_csv: "O CSV está incompleto ou contém uma estrutura inválida. Exporte o arquivo novamente.",
  unsupported_layout: "Este arquivo não corresponde ao relatório mensal por vendedor da Shopee suportado aqui.",
  row_limit: "Esta prévia aceita até 10.000 linhas. Use um relatório menor.",
  empty_report: "O arquivo tem cabeçalhos, mas não contém vendedores para conferir.",
  invalid_field: "Um campo do relatório tem formato ou tamanho não suportado.",
  invalid_amount: "Uma comissão tem formato monetário não reconhecido. Nenhum total parcial foi calculado.",
  invalid_reference_period: "Um mês de conclusão não foi reconhecido. Nenhuma competência fiscal foi presumida.",
  invalid_contract: "Não foi possível validar todos os dados do relatório. Nenhum total parcial foi calculado.",
};

export function ReportPreview({ companies, saveAction, initialCompanyId,automaticUpload=false }: {
  companies: Company[]; initialCompanyId?: string;
  automaticUpload?:boolean;
  saveAction?: (form: FormData) => Promise<{ id?: string; duplicate?: boolean; error?: string }>;
}) {
  const navigationPending = useWorkspaceNavigationPending();
  const [companyId, setCompanyId] = useState(companies.some(company => company.id === initialCompanyId) ? initialCompanyId! : companies.length === 1 ? companies[0].id : "");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ id: string; duplicate: boolean } | null>(null);
  const generation = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const selectedCompany = companies.find((company) => company.id === companyId);
  const automatic=automaticUpload&&Boolean(saveAction),router=useRouter();

  useEffect(() => () => { generation.current++; }, []);

  useEffect(() => {
    // Move focus only after React has mounted the result, without an animation.
    if (preview) resultHeading.current?.focus();
  }, [preview]);

  function reset() {
    generation.current++;
    setPreview(null);
    setError("");
    setPending(false);
    setSaved(null);
  }

  async function persist(source=file,company=selectedCompany,current=generation.current) {
    if (!saveAction || !source || !company || saving) return;
    setSaving(true);
    setError("");
    try {
      const form = new FormData();
      form.set("company_id", company.id);
      form.set("file", source);
      const result = await saveAction(form);
      if (generation.current !== current) return;
      if (result.id) {setSaved({ id: result.id, duplicate: result.duplicate === true });if(automatic&&!navigationPending?.current)router.replace(`/painel/importacoes?empresa=${company.id}&relatorio=${result.id}`);}
      else setError(result.error ?? "Não foi possível salvar o relatório.");
    } catch { if (generation.current === current) setError("Não foi possível confirmar o salvamento. Você pode tentar novamente."); }
    finally { setSaving(false); }
  }

  async function inspectFile(source:File,current:number) {
    if (!source.name.toLowerCase().endsWith(".csv")) {
      setError("Escolha o arquivo CSV do relatório mensal por vendedor.");
      return;
    }
    if (!source.size || source.size > MAX_SHOPEE_CSV_BYTES) {
      setError(errorMessages.file_size);
      return;
    }
    setPending(true);
    try {
      const [parser, buffer] = await Promise.all([import("@/lib/shopee-seller-csv"), source.arrayBuffer()]);
      if (generation.current !== current) return;
      const result = await parser.parseShopeeSellerCsv(new Uint8Array(buffer));
      if (generation.current !== current) return;
      if (result.error) {
        const detail = result.error.record ? ` Registro ${result.error.record}${result.error.field ? `, campo “${result.error.field}”` : ""}.` : "";
        setError(errorMessages[result.error.code] + detail);
      } else {
        setPreview(result.data);
        return result.data;
      }
    } catch {
      if (generation.current === current)
        setError("Não foi possível ler o arquivo neste navegador. Tente novamente.");
    } finally {
      if (generation.current === current) setPending(false);
    }
  }

  async function inspect(event:React.FormEvent<HTMLFormElement>){event.preventDefault();reset();if(file&&selectedCompany)await inspectFile(file,generation.current);}
  async function chooseFile(source:File|null){reset();setFile(source);if(!automatic||!source||!selectedCompany)return;
    const current=generation.current;const parsed=await inspectFile(source,current);if(parsed&&generation.current===current)await persist(source,selectedCompany,current);
  }

  if (!companies.length) return (
    <section className="dashboard-welcome">
      <FileSpreadsheet size={36} aria-hidden="true" />
      <h2>Primeiro, cadastre sua empresa.</h2>
      <p>O CNPJ emissor precisa ser escolhido separadamente dos vendedores do relatório.</p>
      <Link className="btn btn--primary" href="/painel/empresas/nova">Cadastrar empresa</Link>
    </section>
  );

  return (
    <>
      <form onSubmit={inspect} className="report-form" aria-busy={pending||saving}>
        <div className="form-grid report-upload-grid">
          <div className="field report-upload-company">
            {automaticUpload && initialCompanyId && selectedCompany ? <>
              <span className="field-title">Empresa emissora</span>
              <div className="context-value"><strong>{selectedCompany.legal_name}</strong><span className="mono">{formatCompanyDocument(selectedCompany.cnpj)}</span></div>
              <p className="field-hint">Para trocar a empresa, use o seletor no topo do painel.</p>
            </> : <>
              <label htmlFor="report-company">Empresa emissora</label>
              <select id="report-company" required disabled={saving} value={companyId} onChange={(event) => { reset(); setCompanyId(event.target.value); }}>
                <option value="" disabled>Escolha sua empresa</option>
                {companies.map((company) => <option key={company.id} value={company.id}>{company.legal_name} · {company.cnpj}</option>)}
              </select>
              <p className="field-hint">As notas do lote serão emitidas por esta empresa.</p>
            </>}
          </div>
          <div className="field report-upload-file">
            <label htmlFor="report-file">Relatório mensal da Shopee</label>
            <FileControl file={file} prompt="Escolher arquivo CSV" detail="Relatório mensal por vendedor"
              input={{ ref: fileInput, id: "report-file", accept: ".csv,text/csv", required: true, disabled: saving,
                "aria-describedby": "report-file-hint report-error", onChange: event => { void chooseFile(event.target.files?.[0] ?? null); } }} />
            <p id="report-file-hint" className="field-hint">CSV em UTF-8, até 512 KB e 10.000 linhas.</p>
          </div>
        </div>
        <div className="report-actions">
          {!automatic&&<button className="btn btn--primary" type="submit" disabled={pending || saving || !selectedCompany || !file} aria-busy={pending}>
            <ActionLabel pending={pending} idle={<><FileSpreadsheet size={18} aria-hidden="true" />Conferir relatório</>} busy={"Conferindo relatório…"} />
          </button>}
          {automatic&&(pending||saving)&&<p role="status">{pending?"Conferindo relatório…":"Salvando e preparando a revisão…"}</p>}
          {file && <button className="btn btn--secondary" type="button" disabled={saving} onClick={() => { reset(); setFile(null); if (fileInput.current) fileInput.current.value = ""; }}>Limpar arquivo</button>}
          {preview && saveAction && !saved&&!automatic && <button className="btn btn--secondary" type="button" disabled={saving} onClick={()=>persist()} aria-busy={saving}><ActionLabel pending={saving} idle={"Salvar importação"} busy={"Salvando importação…"} /></button>}
          {automatic&&preview&&!saving&&error&&<button className="btn btn--secondary" type="button" onClick={()=>persist()}>Tentar salvar novamente</button>}
        </div>
        <p id="report-error" className="field-error" role="alert">{error}</p>
        <p className="report-privacy"><LockKeyhole size={16} aria-hidden="true" /> {automatic?"O CSV é salvo na sua conta para revisão. O envio das notas exige sua confirmação.":saveAction ? "A conferência é local. Ao salvar a importação, o original será enviado e armazenado de forma privada na sua conta." : "O arquivo é lido neste navegador e não é enviado nem salvo. Use “Limpar arquivo” para descartar a prévia."}</p>
        {saved && <p className="save-notice motion-feedback" data-tone="success" role="status">{saved.duplicate ? "Este arquivo já estava salvo nesta empresa." : "Importação salva. O processamento continua sem precisar manter esta página aberta."} <Link className="text-link" href={`/painel/importacoes/historico/${saved.id}`}>Abrir importação</Link></p>}
      </form>

      {preview && !automatic && <ReportResults preview={preview} companyName={selectedCompany?.legal_name ?? ""} headingRef={resultHeading} />}
    </>
  );
}
