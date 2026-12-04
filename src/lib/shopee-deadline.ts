const saoPauloDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const saoPauloMonth = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", month: "long", year: "numeric" });

const notice = {
  startsOn: "2026-12-01",
  deadline: "2026-12-03",
  dateLabel: "03/12/2026",
  source: "https://t.me/afiliadosshopeebroficial/8032",
  instructions: "https://help.shopee.com.br/portal/10/article/158570",
  title: "Comissão da Shopee: confira o prazo da sua nota",
  message: "Se você ainda não enviou a NFS-e da comissão paga pela própria Shopee, confira sua fatura. O prazo anunciado para este ciclo é 03/12/2026. Na fatura, abra “Nota fiscal da comissão Shopee” e anexe o PDF. Este aviso não se refere às notas de Comissão Extra dos vendedores. Se você já enviou o PDF, não precisa enviar de novo.",
} as const;

export function shopeeDeadlineNotice(now = new Date()) {
  const date = saoPauloDate.format(now);
  return date >= notice.startsOn && date <= notice.deadline ? notice : null;
}

// Monthly panel reminder only; the verified email campaign keeps its own dates.
export function shopeeDeadlinePanelNotice(now = new Date()) {
  const [year, month, day] = saoPauloDate.format(now).split("-");
  if (day > "03") return null;
  const dateLabel = `03/${month}/${year}`;
  return {
    deadline: `${year}-${month}-03`,
    dateLabel,
    instructions: notice.instructions,
    title: `Comissão da Shopee: lembrete de ${saoPauloMonth.format(now)}`,
    message: `Confira até ${dateLabel} a NFS-e da comissão paga pela própria Shopee. Veja na sua fatura o prazo de envio e, em “Nota fiscal da comissão Shopee”, as orientações para anexar o PDF. Este lembrete não se refere às notas de Comissão Extra dos vendedores. Se você já enviou o PDF, não precisa enviar de novo.`,
  };
}

export function shopeeDeadlineDraft() {
  return {
    subject: notice.title,
    text: [
      "Olá!",
      notice.message,
      "Comunicado da Shopee: " + notice.source,
      "Como enviar a nota: " + notice.instructions,
      "Equipe RexNotas",
    ].join("\n\n"),
  };
}
