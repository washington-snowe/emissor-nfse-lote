import type { ReviewIssue } from "./review.ts";

const fieldMessages: Record<string, string> = {
  "recipient.country": "Informe o país do tomador com duas letras, como BR ou CN.",
  "recipient.cnpj": "Confira o CNPJ do tomador.",
  "recipient.cpf": "Confira o CPF do tomador.",
  "recipient.nif": "Informe o NIF ou selecione o motivo real da ausência de NIF.",
  "recipient.no_nif_reason": "Selecione o motivo da ausência de NIF do tomador no exterior.",
  "recipient.name": "Informe o nome ou a razão social do tomador.",
  "recipient.foreign_address": "O tomador identificado por NIF precisa de endereço no exterior.",
  "recipient.address_country": "O país do endereço precisa corresponder ao país do tomador.",
  "recipient.postal_code": "Confira o código postal do endereço informado.",
  "recipient.municipality": "Informe o código IBGE do município do endereço.",
  "recipient.city": "Informe a cidade do endereço no exterior.",
  "recipient.province": "Informe o estado, a província ou a região do endereço.",
  "recipient.street": "Informe o logradouro ou desmarque o endereço quando ele for opcional.",
  "recipient.number": "Informe o número do endereço.",
  "recipient.district": "Informe o bairro ou distrito do endereço.",
  foreign_trade_required: "Confira os parâmetros de comércio exterior em Empresa → Serviço/Avançado.",
  foreign_amount: "Informe o valor desta linha na moeda configurada para comércio exterior.",
  "foreign.amount": "Confira o valor desta linha na moeda de comércio exterior.",
  intermediary_required: "Informe o intermediário exigido pela configuração de retenção.",
  ibscbs_profile_required_for_2027: "Esta competência exige a configuração fiscal de 2027, ainda não disponível neste perfil.",
};

/** Only fixed field identifiers escape the builder; never expose arbitrary exception text. */
export function fiscalIssueField(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const field = error.message.startsWith("Invalid fiscal field: ") ? error.message.slice(22) : "";
  return Object.hasOwn(fieldMessages, field) ? field : undefined;
}

export function reviewIssueMessage(issue: ReviewIssue): string {
  if (issue.field && Object.hasOwn(fieldMessages, issue.field)) return fieldMessages[issue.field];
  switch (issue.code) {
    case "unsupported_amount": return "Confira o valor e a moeda no relatório original. Nenhum valor foi descartado.";
    case "duplicate_source": return "A mesma loja e mês aparecem mais de uma vez. Confira o relatório original.";
    case "source_identity": return "Confira o identificador da loja e o mês no relatório original.";
    case "invalid_delivery": return "Confira o e-mail do vendedor no relatório ou o agrupamento com destinos diferentes.";
    case "group_amount": return "Confira os valores das linhas que serão consolidadas.";
    case "row_limit": return "A revisão fiscal aceita até 500 linhas por relatório.";
    case "review_fields": return "Confira a competência, o tomador e o agrupamento nos dados do lote.";
    default: return "Confira a identificação do tomador e os campos fiscais desta linha.";
  }
}
