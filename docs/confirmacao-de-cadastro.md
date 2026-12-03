# Confirmação de cadastro em outro navegador

O link novo abre uma página local que só verifica o token quando a pessoa clica
em **Confirmar e-mail**. Uma simples visita ou pré-visualização não consome o
token. O código fica no fragmento do link e não entra na URL dos logs
de acesso. Desative rastreamento de cliques no SMTP de autenticação se ele
reescrever o link. O Supabase continua responsável pela validade e pelo uso único, sem
desabilitar a confirmação de e-mail. O fluxo PKCE anterior permanece disponível
para links antigos. A solicitação de reenvio usa a API oficial de resend,
respeita o limite do provedor e não informa se o endereço tem uma conta.

## Ativar no Supabase hospedado

1. Publique esta versão no RexNotas primeiro.
2. Confira se **Authentication → URL Configuration → Site URL** é
   `https://www.rexnotas.com.br` (sem barra final).
3. Em **Authentication → Email Templates → Confirm signup**, substitua apenas o
   corpo do modelo pelo HTML de `supabase/templates/confirmation.html`. Mantenha
   o assunto atual e os modelos de recuperação, convite e outros sem alteração.
   Se precisar reverter, restaure somente o corpo anterior desse modelo.
4. Valide numa conta de teste: solicite a confirmação, abra o link em outro
   navegador, conclua com **Confirmar e-mail**, e verifique que um novo uso do
   link não entra novamente. Para recuperar link inválido, use **Reenviar
   confirmação**. Não use dados de clientes para validar a mudança.

O plano escolhido é apenas sugerido na tela de assinatura. Pagamento e acesso
ao painel seguem as mesmas regras. Nenhum dado de assinatura é inferido do link.
