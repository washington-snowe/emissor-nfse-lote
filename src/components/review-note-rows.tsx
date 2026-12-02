"use client";

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import type { FiscalPerson } from "@/lib/nfse/dps";
import type { ReviewCandidate, ReviewIssue, ReviewPreview, ReviewSnapshot } from "@/lib/nfse/review";
import { reviewIssueMessage } from "@/lib/nfse/review-feedback";
import { formatFiscalBrl } from "@/lib/nfse/status";

type Route = { email?: string; reason?: string };

export function ReviewNoteRows({ candidates, common, choice, preview, preparedRows = [], issues = [], routes, renderEditor }: {
  candidates: ReviewCandidate[];
  common?: Partial<FiscalPerson>;
  choice: string;
  preview?: ReviewPreview | ReviewSnapshot;
  preparedRows?: number[]; issues?: ReviewIssue[];
  routes?: Route[];
  renderEditor: (candidate: ReviewCandidate) => ReactNode;
}) {
  const pending = new Set(issues.flatMap(issue => issue.row ? [issue.row] : []));
  return <section className="review-note-list" aria-labelledby="review-note-list-title">
    <div className="review-note-list-heading"><div><h3 id="review-note-list-title">Linhas do relatório <span>{candidates.length}</span></h3>
      <p>Expanda uma linha para conferir os dados e fazer os ajustes.</p></div>
      {pending.size > 0 && <span className="small-status" data-tone="warning">{pending.size} {pending.size === 1 ? "linha com pendência" : "linhas com pendências"}</span>}
    </div>
    <div className="review-note-list-columns" aria-hidden="true"><span>Linha e vendedor</span><span>Conferência</span><span>Valor</span><span /></div>
    {candidates.map(candidate => {
      const person = choice === "single_recipient" ? common ?? {} : candidate.person;
      const rowIssues = issues.filter(issue => issue.row === candidate.row);
      const addressMissing = !person.address;
      const groupIndex = preview?.groups.findIndex(group => group.sourceRows.includes(candidate.row));
      const route = groupIndex !== undefined && groupIndex >= 0 ? routes?.[groupIndex] : undefined;
      const deliveryPending = route && !route.email;
      const prepared = preparedRows.includes(candidate.row);
      const needsReview = rowIssues.length > 0 || Boolean(deliveryPending) || Boolean(person.country && person.country !== "BR" && person.kind !== "no_nif" && addressMissing);
      return <details className="review-note-row" key={candidate.row} data-row={candidate.row}>
        <summary>
          <span className="review-note-identity"><span className="review-note-number">{candidate.row}</span><span><strong>{candidate.storeName}</strong><span className="review-note-subtitle">{person.legalName || "Tomador a conferir"}{person.country ? ` · ${person.country}` : ""}</span>{route && <span className="review-note-subtitle">Entrega: {route.email || "e-mail a revisar"}</span>}</span></span>
          <span className="small-status" data-tone={prepared ? "info" : needsReview ? "warning" : "success"}>{prepared ? "Já preparada" : needsReview ? "Precisa de atenção" : "Dados prontos"}</span>
          <strong className="review-note-money">{formatFiscalBrl(candidate.amount)}</strong>
          <ChevronDown className="review-note-chevron" size={16} aria-hidden="true" />
        </summary>
        <div className="review-note-body">
          {rowIssues.length > 0 && <ul className="review-note-issues" role="alert">{rowIssues.map((issue, index) => <li key={index}>{reviewIssueMessage(issue)}</li>)}</ul>}
          <dl className="review-note-facts">
            <div><dt>Tomador</dt><dd>{person.legalName || "Não informado"}<span>{person.document || "Identificação a conferir"}</span></dd></div>
            <div><dt>Endereço</dt><dd>{person.address ? [person.address.street, person.address.number, person.address.city, person.address.country].filter(Boolean).join(" · ") : "Não informado"}</dd></div>
          </dl>
          {route && <p className={deliveryPending ? "review-note-delivery field-error" : "review-note-delivery field-hint"}>Envio ao vendedor: {route.email ?? (route.reason === "ambiguous_recipient" ? "há destinos diferentes no agrupamento; revise o agrupamento." : "e-mail ausente ou inválido no relatório.")}</p>}
          {!prepared && !needsReview && addressMissing && <p className="field-hint">A ausência de endereço não bloqueia esta prévia. Confira a identificação e os demais dados antes de confirmar.</p>}
          {prepared ? <p className="field-hint">Esta linha já possui uma operação. Acompanhe o resultado em Notas; ela não será enviada novamente por esta revisão.</p> : renderEditor(candidate)}
        </div>
      </details>;
    })}
  </section>;
}
