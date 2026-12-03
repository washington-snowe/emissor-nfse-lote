"use client";
import { ActionLabel } from "@/components/action-label";
import { startTransition, useActionState, useState, useRef, type Ref } from "react";
import { PersonFields, personFromForm } from "./person-fields";
import { ReviewNoteRows } from "./review-note-rows";
import { reviewIssueMessage } from "@/lib/nfse/review-feedback";
import type { ReviewCandidate, ReviewSnapshot, ReviewPreview, ReviewIssue } from "@/lib/nfse/review";
import type { QuickReviewInput } from "@/lib/nfse/quick-review";
import type { ReviewState } from "@/app/painel/importacoes/review-actions";

export { PersonFields, personFromForm } from "./person-fields";

export function ReportReviewForm({ candidates, version = 0, initial, defaults, previewOnly = false, rowLayout = false, preparedRows = [], issues = [], emailRoutes,
  onEdit, onPreviewStart, formRef, formId, externalSubmit=false, foreignForAll, currency, needsIntermediary, action }: {
  candidates: ReviewCandidate[]; version?: number; foreignForAll: boolean; currency?: string; needsIntermediary: boolean;
  initial?: ReviewSnapshot | ReviewPreview; defaults?: QuickReviewInput; previewOnly?: boolean; rowLayout?: boolean;
  preparedRows?: number[]; issues?: ReviewIssue[]; emailRoutes?: { email?: string; reason?: string }[];
  onEdit?: () => void; onPreviewStart?: () => void; formRef?: Ref<HTMLFormElement>; formId?:string; externalSubmit?:boolean;
  action: (previous: ReviewState, form: FormData) => Promise<ReviewState>;
}) {
  const [choice, setChoice] = useState(initial?.recipientChoice ?? defaults?.recipientChoice ?? "");
  const common = initial?.recipientChoice === "single_recipient" ? initial.groups[0].recipient : defaults?.commonRecipient;
  const middle = initial?.groups[0].intermediary ?? defaults?.intermediary;
  const [commonCountry, setCommonCountry] = useState(common?.country ?? ""), [intermediaryCountry, setIntermediaryCountry] = useState(middle?.country ?? "");
  const [intermediary, setIntermediary] = useState(needsIntermediary || Boolean(middle));
  const [state, submit, pending] = useActionState(action, {});
  const [validationError, setValidationError] = useState("");
  const settings = useRef<HTMLDetailsElement>(null);
  const commonForeign = Boolean(foreignForAll || commonCountry && commonCountry !== "BR" || intermediary && intermediaryCountry && intermediaryCountry !== "BR");
  const commonSettings = <>
    <div className="form-grid">
      <div className="field"><label htmlFor="review-competence">Data de competência *</label><input id="review-competence" name="competenceDate" type="date" defaultValue={initial?.competenceDate ?? defaults?.competenceDate} required /><p className="field-hint">O mês de conclusão do CSV não define essa data.</p></div>
      <div className="field"><label htmlFor="review-type">Tipo de comissão *</label><input id="review-type" name="commissionType" defaultValue={initial?.commissionType ?? defaults?.commissionType} maxLength={120} required /></div>
      <div className="field"><label htmlFor="review-recipient">Quem é o tomador? *</label><select id="review-recipient" value={choice} onChange={e => setChoice(e.target.value)} required>
        <option value="">Escolha conforme a orientação fiscal</option><option value="reported_sellers">Os vendedores informados no relatório</option><option value="single_recipient">Uma mesma pessoa ou empresa informada por mim</option>
      </select></div>
      <div className="field"><label htmlFor="review-grouping">Como preparar a prévia? *</label><select id="review-grouping" name="grouping" defaultValue={initial?.grouping ?? defaults?.grouping ?? ""} required>
        <option value="">Selecione</option><option value="per_row">Uma nota prevista por linha do CSV</option><option value="same_recipient">Consolidar dados idênticos do mesmo tomador</option>
      </select></div>
    </div>
    <div className="field"><label htmlFor="review-evidence">Referência da orientação sobre tomador e competência *</label><input id="review-evidence" name="evidenceReference" defaultValue={initial?.evidenceReference ?? defaults?.evidenceReference} required minLength={3} maxLength={500} /></div>
    {choice === "single_recipient" && <section><h3>Tomador informado</h3><PersonFields prefix="common" initial={common} onCountryChange={setCommonCountry} /></section>}
    <label className="fiscal-checkbox"><input type="checkbox" checked={intermediary} disabled={needsIntermediary} onChange={e => setIntermediary(e.target.checked)} /> Há intermediário identificado nesta operação</label>
    {intermediary && <section><h3>Intermediário</h3><PersonFields prefix="intermediary" initial={middle} onCountryChange={setIntermediaryCountry} /></section>}
  </>;
  const foreignValue = (candidate: ReviewCandidate) => <div className="field" key={candidate.row}>
    <label htmlFor={`foreign-value-${candidate.row}`}>Linha {candidate.row} · valor na moeda informada *</label>
    <input id={`foreign-value-${candidate.row}`} name={`row-${candidate.row}.foreignAmount`} defaultValue={candidate.foreignAmount} required maxLength={18} />
    {currency && <p className="field-hint">Moeda do perfil fiscal · código {currency}.</p>}
  </div>;
  const personEditor = (candidate: ReviewCandidate) => <>
    <p className="field-hint">Mês de conclusão informado: {candidate.referencePeriod}. Revise os dados abaixo.</p>
    <PersonFields prefix={`row-${candidate.row}`} initial={candidate.person} foreignAmount={candidate.foreignAmount}
      foreignForAll={foreignForAll || Boolean(intermediary && intermediaryCountry && intermediaryCountry !== "BR")} currency={currency} />
  </>;
  return <form id={formId} ref={formRef} noValidate={rowLayout} className={`company-form fiscal-profile-form${rowLayout ? " review-lines-form" : ""}`} onChangeCapture={() => { setValidationError(""); onEdit?.(); }}
    onInvalidCapture={event => {
      // Validation runs before submit. Reveal only the first invalid field and
      // wait for the disclosure layout so a closed row cannot trap browser focus.
      event.preventDefault();
      const first = event.currentTarget.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input:invalid, select:invalid, textarea:invalid");
      if (!first || first !== event.target) return;
      const opened: HTMLDetailsElement[] = [];
      let ancestor: HTMLElement | null = first;
      while (ancestor && ancestor !== event.currentTarget) {
        if (ancestor instanceof HTMLDetailsElement) { ancestor.dataset.invalidReveal = "true"; ancestor.open = true; opened.push(ancestor); }
        ancestor = ancestor.parentElement;
      }
      const label = first.labels?.[0]?.textContent?.replace(/\s*\*$/, "").trim();
      setValidationError(label ? `Confira o campo “${label}” na seção aberta.` : "Confira os campos obrigatórios na seção aberta.");
      requestAnimationFrame(() => {
        if (first.isConnected) { first.scrollIntoView({ block: "nearest" }); first.focus({ preventScroll: true }); }
        requestAnimationFrame(() => opened.forEach(detail => { delete detail.dataset.invalidReveal; }));
      });
    }} onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget), request = new FormData();
      request.set("version", String(state.version ?? version));
      request.set("review", JSON.stringify({ competenceDate: fields.get("competenceDate"), commissionType: fields.get("commissionType"),
        evidenceReference: fields.get("evidenceReference"), recipientChoice: choice, grouping: fields.get("grouping"),
        confirmRecipientRole: !previewOnly && fields.get("confirmRecipientRole") === "on", commonRecipient: choice === "single_recipient" ? personFromForm(fields, "common") : undefined,
        intermediary: intermediary ? personFromForm(fields, "intermediary") : undefined,
        recipients: candidates.map(candidate => ({ row: candidate.row, person: choice === "reported_sellers" ? preparedRows.includes(candidate.row) ? candidate.person : personFromForm(fields, `row-${candidate.row}`) : undefined,
          foreignAmount: fields.get(`row-${candidate.row}.foreignAmount`) || undefined })) }));
      if (previewOnly) onPreviewStart?.();
      startTransition(() => submit(request));
    }}>
    <fieldset disabled={pending}>
      {!rowLayout && <><legend>{previewOnly ? "Altere os dados que precisar" : "Prepare a revisão fiscal"}</legend>
        <p>{previewOnly ? "Atualize a prévia após alterar os dados. A confirmação do lote fica no resumo desta página." : "Os vendedores são candidatos a tomador. Confirme a relação de prestação conforme sua orientação fiscal antes de usar seus dados."}</p></>}
      {rowLayout ? <details ref={settings} className="quick-review-edit review-batch-settings"><summary>Alterar dados</summary><p className="field-hint">Competência, tomador e agrupamento deste lote.</p>{commonSettings}</details> : commonSettings}
      {rowLayout ? <ReviewNoteRows candidates={candidates} common={common} choice={choice} preview={initial} preparedRows={preparedRows} issues={issues} routes={emailRoutes}
        renderEditor={candidate => choice === "reported_sellers" ? personEditor(candidate) : <>
          <button className="text-link" type="button" onClick={() => {
            if (settings.current) { settings.current.open = true; settings.current.scrollIntoView({ block: "nearest" }); settings.current.querySelector<HTMLInputElement>('[name="common.legalName"]')?.focus(); }
          }}>Editar tomador do lote</button>
          {commonForeign && foreignValue(candidate)}
        </>} /> : <>
        {choice === "reported_sellers" && <div className="review-candidates">{candidates.map(candidate => <details className="company-details" key={candidate.row}>
          <summary>Linha {candidate.row} · {candidate.storeName}</summary>{personEditor(candidate)}
        </details>)}</div>}
        {choice === "single_recipient" && commonForeign && <section><h3>Valores de comércio exterior por linha</h3><p>Confira cada valor na moeda do perfil fiscal{currency ? ` · código ${currency}` : ""}.</p><div className="form-grid">{candidates.map(foreignValue)}</div></section>}
      </>}
      {!previewOnly && <label className="fiscal-checkbox review-role-confirmation"><input type="checkbox" name="confirmRecipientRole" required /> Confirmo que os tomadores, a competência e o agrupamento escolhidos correspondem às operações deste relatório.</label>}
    </fieldset>
    {validationError && <p className="form-error" role="alert">{validationError}</p>}
    {state.error && <div className="form-error" role="alert"><p>{state.error}</p>{state.issues?.length ? <ul>{state.issues.slice(0, 30).map((issue, index) => <li key={index}>{issue.row ? `Linha ${issue.row}: ` : ""}{reviewIssueMessage(issue)}</li>)}</ul> : null}</div>}
    {state.success && <p className="save-notice" role="status">{state.success}</p>}
    <div className="review-update">{!externalSubmit&&<button className="btn btn--secondary" type="submit" disabled={pending || !choice} aria-busy={pending}><ActionLabel pending={pending} idle={previewOnly ? "Atualizar prévia" : "Preparar prévia das notas"} busy="Conferindo a revisão…" /></button>}
      <p className="field-hint">{previewOnly ? "Atualizar a prévia não confirma a revisão nem envia notas." : "Preparar salva a revisão e valida o formato. A prévia será exclusivamente de homologação; nenhuma nota será transmitida."}</p></div>
  </form>;
}
