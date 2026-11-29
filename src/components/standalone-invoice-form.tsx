"use client";
import { ActionLabel } from "@/components/action-label";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import type { FiscalProfile } from "@/lib/nfse/dps";
import type { StandaloneDefaults } from "@/lib/nfse/standalone";
import type { FiscalActionState } from "@/app/painel/notas/actions";
import { PersonFields, personFromForm } from "@/components/report-review-form";
import { ProductionAccessCheck } from "@/components/production-access-check";
import { formatBrlCentsInput, parseBrlInput } from "@/lib/nfse/amount-input";
import { formatFiscalBrl } from "@/lib/nfse/status";
import { mailbox } from "@/lib/email/routing";

export function StandaloneInvoiceForm({ initial, competenceDate, requestId, templateVersion = 0, companyId, readiness, environment = "homologation", productionReady = false, emailAvailable = false, action }: {
  initial: StandaloneDefaults; competenceDate: string; requestId: string; templateVersion?: number; profileVersion: number; companyId: string; readiness: string;
  action: (form: FormData) => Promise<FiscalActionState>;
  environment?: "production" | "homologation"; productionReady?: boolean; emailAvailable?: boolean;
}) {
  const router = useRouter();
  const refreshProduction = useCallback(async () => { router.refresh(); }, [router]);
  const production = environment === "production", environmentLabel = production ? "produção" : "homologação";
  const [result, setResult] = useState<FiscalActionState>({}), [nonce, setNonce] = useState(requestId);
  const [pending, start] = useTransition();
  const [amountInput, setAmountInput] = useState("");
  const [country, setCountry] = useState(initial.recipient.country);
  const [middle, setMiddle] = useState(Boolean(initial.intermediary));
  const [middleCountry, setMiddleCountry] = useState(initial.intermediary?.country ?? "");
  const [taxation, setTaxation] = useState(initial.configuration.issTaxation);
  const [serviceCountry, setServiceCountry] = useState(initial.configuration.serviceCountry ?? "");
  const [withholding, setWithholding] = useState(initial.configuration.issWithholding);
  const [totalsMode, setTotalsMode] = useState(initial.configuration.totals.mode);
  const [preview, setPreview] = useState({ legalName: initial.recipient.legalName, document: initial.recipient.document, competence: competenceDate });
  const [draft, setDraft] = useState<{ request: FormData; amount: string; description: string; recipient: string; document: string; competence: string; email: string }>();
  const [reviewed, setReviewed] = useState(false), [sendEmail, setSendEmail] = useState(false);
  const reviewDialog = useRef<HTMLDialogElement>(null), reviewTitle = useRef<HTMLHeadingElement>(null), inFlight = useRef(false);
  useEffect(() => {
    const dialog = reviewDialog.current;
    if (!draft || !dialog) return;
    const overflow = document.body.style.overflow;
    dialog.showModal(); document.body.style.overflow = "hidden"; reviewTitle.current?.focus();
    return () => { document.body.style.overflow = overflow; if (dialog.open) dialog.close(); };
  }, [draft]);
  const formRef = useRef<HTMLFormElement>(null), amountRef = useRef<HTMLInputElement>(null);
  const p = initial.configuration;
  const field = (name: string, label: string, value = "", required = false, maxLength = 60, type = "text") => <div className="field" key={name}>
    <label htmlFor={`single-${name}`}>{label}{required ? " *" : ""}</label><input id={`single-${name}`} name={name} type={type} defaultValue={value} required={required} maxLength={maxLength} />
  </div>;
  const select = (name: string, label: string, options: [string, string][], value = "") => <div className="field" key={name}><label htmlFor={`single-${name}`}>{label} *</label><select id={`single-${name}`} name={name} defaultValue={value} required>{options.map(([code, label]) => <option value={code} key={code}>{label}</option>)}</select></div>;
  return <form ref={formRef} className="company-form fiscal-profile-form standalone-form" onChange={event => {
    const fields = new FormData(event.currentTarget);
    setPreview({ legalName: String(fields.get("single-recipient.legalName") ?? ""), document: String(fields.get("single-recipient.document") ?? ""), competence: String(fields.get("competenceDate") ?? "") });
  }} onSubmit={event => {
    event.preventDefault();
    if (pending || production && !productionReady) return;
    const trigger = (event.nativeEvent as SubmitEvent).submitter?.getBoundingClientRect();
    if (trigger && reviewDialog.current) {
      reviewDialog.current.style.setProperty("--review-trigger-x", `${trigger.left + trigger.width / 2}px`);
      reviewDialog.current.style.setProperty("--review-trigger-y", `${trigger.top + trigger.height / 2}px`);
    }
    const fields = new FormData(event.currentTarget), request = new FormData();
    const get = (name: string) => String(fields.get(name) ?? "").trim();
    const configuration: Record<string, unknown> = { ...p };
    for (const name of ["issuerMunicipality", "issuerRegistration", "series", "serviceMunicipality", "serviceCountry", "nationalTaxCode", "municipalTaxCode", "nbsCode", "description", "issTaxation", "issWithholding", "issRate", "specialRegime", "simplesAssessment", "immunityType", "exportResultCountry"]) {
      configuration[name] = get(name) || undefined;
    }
    configuration.simplesOption = p.simplesOption;
    configuration.totals = { mode: get("totals.mode"), percent: get("totals.percent"), federal: get("totals.federal"), state: get("totals.state"), municipal: get("totals.municipal") };
    request.set("request_id", nonce); request.set("template_version", String(result.templateVersion ?? templateVersion));
    if (fields.get("remember") === "on") request.set("remember", "on");
    const recipient = personFromForm(fields, "single-recipient");
    const amount = parseBrlInput(get("amount"));
    if (!amount) { setResult({ error: "Informe um valor maior que zero, com até duas casas decimais." }); amountRef.current?.focus(); return; }
    if (sendEmail && !mailbox(recipient.email)) {
      setResult({ error: "Informe um e-mail válido para o tomador antes de preparar a entrega." });
      const details = formRef.current?.querySelector<HTMLDetailsElement>(".standalone-details"); if (details) details.open = true;
      formRef.current?.querySelector<HTMLInputElement>('[name="single-recipient.email"]')?.focus(); return;
    }
    request.set("environment", environment);
    if (sendEmail) request.set("send_email", "on");
    request.set("payload", JSON.stringify({ amount: get("amount"), competenceDate: get("competenceDate"), reference: get("reference"),
      commissionType: get("commissionType"), recipient,
      intermediary: middle ? personFromForm(fields, "single-intermediary") : undefined, foreignAmount: get("foreignAmount") || undefined, configuration }));
    setResult({ templateVersion: result.templateVersion }); setReviewed(false);
    setDraft({ request, amount, description: String(configuration.description ?? ""), recipient: recipient.legalName, document: recipient.document, competence: get("competenceDate"), email: sendEmail ? recipient.email : "" });
  }}>
    {production && !productionReady && <ProductionAccessCheck companyId={companyId} onVerified={refreshProduction} />}
    <fieldset disabled={pending || Boolean(result.id)}>
      <legend>Dados da nota</legend>
      <div className="standalone-primary-grid"><div>
        <div className="field standalone-amount"><label htmlFor="single-amount">Quanto você vai faturar? *</label><div className="standalone-amount-input"><span aria-hidden="true">R$</span><input ref={amountRef} id="single-amount" name="amount" inputMode="numeric" placeholder="0,00" required maxLength={30} autoComplete="off" value={amountInput} aria-describedby="single-amount-hint" onChange={event => {
          const input = event.currentTarget;
          const formatted = formatBrlCentsInput(input.value);
          if (formatted === null) return;
          const deleting = (event.nativeEvent as InputEvent).inputType?.startsWith("delete");
          setAmountInput(deleting && formatted === "0,00" ? "" : formatted);
          requestAnimationFrame(() => { if (document.activeElement === input) input.setSelectionRange(input.value.length, input.value.length); });
        }} /></div><p id="single-amount-hint" className="field-hint">Digite os números: 1234 vira 12,34. Os centavos e milhares são preenchidos automaticamente.</p></div>
        {field("competenceDate", "Data de competência", competenceDate, true, 10, "date")}
      </div><div className="standalone-recipient"><span className="field-title">Tomador da nota</span><strong>{preview.legalName || "Informe o tomador"}</strong><span>{preview.document}</span><p>Confira o tomador e os dados do serviço em “Alterar dados da nota”.</p></div></div>
      <p className="field-hint standalone-readiness">{production ? "Produção" : "Homologação"} · {readiness}</p>
      <details className="company-details standalone-details"><summary>Alterar dados da nota</summary>
        <h3>Serviço e competência</h3><div className="form-grid">
          {field("commissionType", "Tipo de comissão", initial.commissionType, true, 120)}
          {field("reference", "Referência do pagamento, se houver", "", false, 200)}
        </div><p className="field-hint">Confira a competência do serviço. Para outro pagamento com os mesmos dados e valor, informe uma referência própria.</p>
        <h3>Tomador</h3><PersonFields prefix="single-recipient" initial={initial.recipient} onCountryChange={setCountry} />
        <h3>Configuração fiscal</h3><div className="form-grid">
          {field("issuerMunicipality", "Município emissor · código IBGE", p.issuerMunicipality, true, 7)}
          {field("issuerRegistration", "Inscrição municipal", p.issuerRegistration, false, 15)}
          {field("series", "Série do aplicativo", p.series, true, 5)}
          {field("serviceMunicipality", "Município da prestação · código IBGE", p.serviceMunicipality, false, 7)}
          <div className="field"><label htmlFor="single-service-country">País da prestação · ISO de 2 letras</label><input id="single-service-country" name="serviceCountry" value={serviceCountry} onChange={e => setServiceCountry(e.target.value.toUpperCase())} maxLength={2} /></div>
          {field("nationalTaxCode", "Código de tributação nacional", p.nationalTaxCode, true, 6)}
          {field("municipalTaxCode", "Código de tributação municipal", p.municipalTaxCode, false, 20)}
          {field("nbsCode", "Código NBS, se aplicável", p.nbsCode, false, 9)}
          {select("specialRegime", "Regime especial", [["0", "Nenhum"], ["1", "Cooperativa"], ["2", "Estimativa"], ["3", "Microempresa municipal"], ["4", "Notário ou registrador"], ["5", "Profissional autônomo"], ["6", "Sociedade de profissionais"], ["9", "Outro"]], p.specialRegime)}
          {p.simplesOption === "3" && select("simplesAssessment", "Apuração pelo Simples", [["1", "Federais e ISS pelo Simples"], ["2", "ISS fora do Simples"], ["3", "Federais e ISS fora do Simples"]], p.simplesAssessment)}
          <div className="field"><label htmlFor="single-taxation">Tributação do ISS *</label><select id="single-taxation" name="issTaxation" value={taxation} onChange={e => setTaxation(e.target.value as FiscalProfile["issTaxation"])}><option value="1">Tributável</option><option value="2">Imunidade</option><option value="3">Exportação</option><option value="4">Não incidência</option></select></div>
          <div className="field"><label htmlFor="single-withholding">Retenção do ISS *</label><select id="single-withholding" name="issWithholding" value={withholding} onChange={e => { setWithholding(e.target.value as typeof withholding); if (e.target.value === "3") setMiddle(true); }}><option value="1">Não retido</option><option value="2">Pelo tomador</option><option value="3">Pelo intermediário</option></select></div>
          {field("issRate", "Alíquota do ISS, se exigida (%)", p.issRate, false, 4)}
          {taxation === "2" && select("immunityType", "Tipo de imunidade", [["0", "Não informado na origem"], ["1", "Entes públicos"], ["2", "Templos"], ["3", "Entidades do art. 150, VI, c"], ["4", "Livros e periódicos"], ["5", "Fonogramas e videofonogramas"]], p.immunityType)}
          {taxation === "3" && field("exportResultCountry", "País do resultado · ISO de 2 letras", p.exportResultCountry, true, 2)}
        </div><div className="field"><label htmlFor="single-description">Descrição do serviço *</label><textarea id="single-description" name="description" rows={4} defaultValue={p.description} required maxLength={2000} /></div>
        <div className="field"><label htmlFor="single-totals">Estimativa dos tributos *</label><select id="single-totals" name="totals.mode" value={totalsMode} onChange={e => setTotalsMode(e.target.value as typeof totalsMode)}>
          {p.simplesOption === "2" ? <option value="not_informed">Não informar · MEI</option> : <option value="simples_percent">Percentual do Simples</option>}<option value="percentages">Percentuais por esfera</option><option value="amounts">Valores por esfera</option>
        </select></div>
        {totalsMode === "simples_percent" && field("totals.percent", "Percentual aproximado do Simples (%)", p.totals.mode === "simples_percent" ? p.totals.percent : "", true, 5)}
        {["percentages", "amounts"].includes(totalsMode) && <div className="form-grid">{(["federal", "state", "municipal"] as const).map((name, index) => field(`totals.${name}`, ["Federal", "Estadual", "Municipal"][index], p.totals.mode === "percentages" || p.totals.mode === "amounts" ? p.totals[name] : "", true, 18))}</div>}
        <label className="fiscal-checkbox"><input type="checkbox" checked={middle} disabled={withholding === "3"} onChange={e => setMiddle(e.target.checked)} /> Há intermediário nesta operação</label>
        {middle && <PersonFields prefix="single-intermediary" initial={initial.intermediary} onCountryChange={setMiddleCountry} />}
        {(country !== "BR" || middle && middleCountry !== "BR" || serviceCountry || taxation === "3") && field("foreignAmount", "Valor por operação na moeda de comércio exterior", "", true, 30)}
        <p className="field-hint">Parâmetros adicionais de comércio exterior ficam no <Link className="text-link" href={`/painel/empresas/${companyId}/fiscal`}>perfil fiscal da empresa</Link>.</p>
        <label className="fiscal-checkbox"><input name="remember" type="checkbox" defaultChecked /> Usar estes dados nas próximas notas avulsas</label>
      </details>
      {emailAvailable && <label className="fiscal-checkbox standalone-delivery"><input type="checkbox" checked={sendEmail} onChange={event => setSendEmail(event.target.checked)} /> Enviar o XML e o DANFS-e ao e-mail do tomador após a autorização.</label>}
      {sendEmail && <p className="field-hint">Confira o endereço em “Alterar dados da nota”. {production ? "O destino aparecerá na revisão." : "Em homologação, a entrega usa somente o endereço de teste configurado."}</p>}
    </fieldset>
    {result.error && !draft && <p className="form-error" role="alert">{result.error}</p>}
    {result.success && <p className="save-notice" role="status">{result.success}</p>}
    {result.id ? <div className="standalone-actions"><Link className="btn btn--primary" href={`/painel/notas/lotes/${result.id}`}>Acompanhar operação</Link><button className="btn btn--secondary" type="button" onClick={() => {
      setNonce(crypto.randomUUID()); setResult({ templateVersion: result.templateVersion }); setAmountInput("");
      const reference = formRef.current?.elements.namedItem("reference"); if (reference instanceof HTMLInputElement) reference.value = "";
      requestAnimationFrame(() => amountRef.current?.focus());
    }}>Preparar outra nota</button></div> : <button className="btn btn--primary" type="submit" disabled={pending || production && !productionReady}>Revisar nota</button>}
    <p className="field-hint">A revisão não transmite a nota. Você confirma o envio na próxima etapa.</p>
    <dialog ref={reviewDialog} className="quick-review-dialog standalone-review-dialog" aria-labelledby="standalone-review-title" aria-describedby="standalone-review-description"
      onCancel={event => { if (pending) event.preventDefault(); }} onClose={() => { setDraft(undefined); setReviewed(false); }}>
      <header className="quick-review-dialog-header"><div><span className="eyebrow">Nota avulsa · {environmentLabel}</span><h2 id="standalone-review-title" ref={reviewTitle} tabIndex={-1}>Confira sua nota</h2></div>
        <button className="quick-review-close" type="button" aria-label="Fechar revisão da nota" disabled={pending} onClick={() => reviewDialog.current?.close()}><X size={20} aria-hidden="true" /></button></header>
      <div className="quick-review-dialog-body" role="region" aria-label="Resumo da nota" tabIndex={0}><p id="standalone-review-description">Confira o resumo antes de autorizar {production ? "a emissão real" : "o teste em homologação"}.</p>
        {draft && <><dl className="report-totals"><div><dt>Valor da nota</dt><dd>{formatFiscalBrl(draft.amount)}</dd></div><div><dt>Competência</dt><dd>{draft.competence.split("-").reverse().join("/")}</dd></div></dl>
          <dl className="standalone-review-details"><div><dt>Tomador</dt><dd>{draft.recipient}<span>{draft.document}</span></dd></div><div><dt>Serviço</dt><dd>{draft.description}</dd></div>
            <div><dt>Documentos</dt><dd>{draft.email ? production ? `XML e DANFS-e por e-mail para ${draft.email}` : "Entrega somente no e-mail de teste configurado." : "Download do XML e DANFS-e no painel."}</dd></div></dl></>}
        <p className="field-hint">Confira se esta comissão já foi emitida em outro sistema ou em um relatório. O fluxo individual não identifica automaticamente essa equivalência.</p>
      </div>
      <div className="quick-review-confirm">
        <label className="fiscal-checkbox"><input type="checkbox" checked={reviewed} disabled={pending} onChange={event => setReviewed(event.target.checked)} /> Revisei o valor, o tomador e a competência e autorizo {production ? "a emissão desta nota em produção" : "o envio desta nota em homologação"}{draft?.email ? " e a entrega dos documentos no endereço informado" : ""}.</label>
        {result.error && <p className="form-error" role="alert">{result.error}</p>}
        <div className="review-dialog-actions"><button className="btn btn--secondary" type="button" disabled={pending} onClick={() => reviewDialog.current?.close()}>Voltar e editar</button>
          <button className="btn btn--primary" type="button" disabled={pending || !reviewed} onClick={() => {
            if (!draft || !reviewed || inFlight.current) return;
            inFlight.current = true; draft.request.set("reviewed", "on");
            start(async () => { try { const next = await action(draft.request); setResult(next); if (next.id) setDraft(undefined); }
              catch { setResult({ error: "Não foi possível confirmar o resultado. Repita esta mesma solicitação para consultar a operação existente." }); }
              finally { inFlight.current = false; } });
          }} aria-busy={pending}><ActionLabel pending={pending} idle={`Confirmar e emitir em ${environmentLabel}`} busy={"Confirmando…"} /></button></div>
      </div>
    </dialog>
  </form>;
}
