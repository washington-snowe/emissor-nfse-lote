# Aviso de prazo da comissão Shopee

O painel Início mostra o aviso para contas com empresa cadastrada dentro da janela
do ciclo em São Paulo. Publique somente depois de verificar o comunicado do ciclo. Nenhuma
visita ao painel envia e-mail nem grava dados. Após o prazo anunciado, o aviso
continua no Início até o fim do mês desse ciclo, informando que a data passou e
orientando a conferir a fatura e as instruções atuais da Shopee. Não anuncia
prorrogação nem repete a data no mês seguinte. A janela de e-mail continua
encerrando no prazo original, independentemente da visibilidade no painel.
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

Para outro ciclo, atualize a configuração em `src/lib/shopee-deadline.ts` com
datas e fonte verificadas e aprove o novo texto e público. O dia 3 não passa a
ser regra mensal.
