# Aviso de prazo da comissão Shopee

O painel Início mostra um lembrete mensal para contas com empresa cadastrada,
do dia1 ao dia3, inclusive, no horário de São Paulo. Título, mês, ano e data
03/MM/AAAA são calculados automaticamente, inclusive na virada do ano. No dia4,
o aviso sai e volta no dia1 do próximo mês. Essa regra substitui a exibição
até o fim do ciclo anterior, por pedido do usuário.

O dia3 é a referência do lembrete do RexNotas. O texto orienta conferir o prazo
de envio na própria fatura, sem apresentar o comunicado de dezembro como prova
de um prazo oficial recorrente. Nenhuma visita ao painel envia e-mail nem grava
dados. A campanha de e-mail mantém sua configuração e autorização separadas,
encerrando no prazo original, independentemente da recorrência do painel.
O RexNotas não consulta se o afiliado enviou o PDF à Shopee.

## E-mail: prévia e disparo manual

1. Revise a data na fatura/comunicado do ciclo e o texto. O comando de prévia não
   envia e não precisa de credenciais:
   `node --experimental-strip-types scripts/shopee-deadline-email.ts --preview`.
2. Aplique somente a migração 29 no ambiente aprovado. Com as credenciais
   privadas do Supabase já carregadas, rode o mesmo comando com `--audience`:
   ele retorna só a contagem, sem enviar nem expor endereços. O público é
   formado por titulares não bloqueados, com e-mail de login confirmado e ao
   menos uma empresa cadastrada. Não inclui os e-mails dos vendedores.
3. Só depois de aprovar o texto e o público, configure em um ambiente
   operacional seguro `SHOPEE_DEADLINE_EMAIL_APPROVED=2026-12-03`,
   `SHOPEE_DEADLINE_BREVO_API_KEY` (preferencialmente em conta com cota separada
   da emissão fiscal) e o remetente verificado `NFSE_EMAIL_FROM`. Execute
   `node --experimental-strip-types scripts/shopee-deadline-email.ts --send 2026-12-03 25`
   com o limite aprovado (1–25 por execução). Rode novos lotes apenas dentro do
   prazo e da capacidade do provedor. Não publique o segredo do disparo na
   Vercel; não há cron de envio nem ativação automática. Alternativamente, um
   operador do projeto pode acionar um único titular pelo worker autenticado
   existente, com o prazo aprovado e o UUID da conta elegível. Esse caminho
   usa o remetente e a chave Brevo já configurados no servidor, sem exportá-los.
   O trabalho fiscal e a fila de envio de notas não são executados nessa chamada.
4. Cada conta tem uma reserva persistente por prazo antes da tentativa.
   Aceitação do provedor não prova entrega. Se houver recusa, interrupção ou
   resposta incerta, concilie com o provedor antes de qualquer reenvio:
   o código não recicla automaticamente as reservas. Não use clientes reais
   para validar a implementação.

Para outra campanha de e-mail, atualize a configuração em `src/lib/shopee-deadline.ts`
com datas e fonte verificadas e aprove o novo texto e público. A recorrência
mensal do painel não autoriza novos disparos.
