import type {BatchSummary} from '@/lib/operational-alerts';
export function BatchProgress({summary:s}:{summary:BatchSummary}){
 const complete=s.authorized===s.total&&s.total>0;
 return <section className="batch-progress" aria-label="Resumo do lote">
 <h2>{s.attention>0?'Lote com pendências':s.pending>0?'Emissão em andamento':complete?'Notas autorizadas':'Processamento encerrado'}</h2>
 <dl className="report-totals"><div><dt>Notas autorizadas</dt><dd>{s.authorized} / {s.total}</dd></div><div><dt>Em processamento</dt><dd>{s.pending}</dd></div><div><dt>Precisam de atenção</dt><dd>{s.attention}</dd></div><div><dt>E-mails aceitos pelo provedor</dt><dd>{s.emailRequested?s.emailAccepted:'—'}</dd></div></dl>
 {s.cancelled>0&&<p>{s.cancelled} preparações canceladas.</p>}
 {s.emailRequested?<p>{s.emailPending>0?`${s.emailPending} e-mails em preparação ou envio. `:''}{s.emailAttention>0?`${s.emailAttention} entregas precisam de atenção. `:''}{s.pending>0?'As demais entregas aguardam a autorização das notas. ':''}O envio é automático. Aceitação pelo provedor não comprova chegada à caixa de entrada.</p>:<p>Envio por e-mail não solicitado para este lote.</p>}
 {s.attention>0&&<p>Confira nas linhas abaixo o motivo e os dados que precisam de ajuste. As notas prontas continuam sendo processadas.</p>}
 </section>;
}
