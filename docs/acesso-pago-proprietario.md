# Acesso pago e conta proprietária

A migração30 (`202612030030_paid_issuance_owner_access.sql`) exige plano pago
para uso operacional, com exceção da identidade proprietária já cadastrada em
`private.rex_admin`: `whashingtonexpedito@gmail.com`. O e-mail deve estar
confirmado no Auth, corresponder ao UUID privado e a conta não pode estar banida.
O singleton e a constraint de e-mail fixo impedem configurar outro administrador.
A verificação do servidor e as RPCs de administração continuam obrigatórias;
nome, e-mail em formulário, metadados do cliente ou um link visível não concedem
administração. O código de seis dígitos para concessão de créditos é preservado.

A conta proprietária pode emitir sem assinatura ou saldo de créditos. Novas
autorizações em produção registram consumo `owner_exempt`, sem cota contratada,
crédito finito ou cobrança excedente. Não se alteram documentos autorizados,
contadores de transmissão ou lançamentos financeiros históricos. “Sem limite”
é a isenção comercial de quantidade/cobrança por nota; validações fiscais,
transmissão única e proteções operacionais são mantidas.

Demais contas exigem assinatura **live**, ativa, no período vigente, vinculada
à mesma conta, com uma fatura paga e saldo efetivamente pago não totalmente
estornado (`cash_cents > refunded_cents`). A confirmação é persistida pelo fluxo
Stripe existente. Testes Stripe, checkout incompleto, trial, past_due, unpaid,
paused, canceled, período expirado e ausência de pagamento não liberam emissão.
Cancelamento agendado conserva o período já pago. Franquias e cobrança de
excedentes continuam conforme o plano; não há plano gratuito implícito. Créditos
manuais continuam finitos e não substituem a contratação de um plano.

A regra é aplicada no banco antes de criar empresas, certificados, perfis fiscais,
importações/revisões e lotes/operações. É conferida novamente quando o contador
de transmissão é incrementado, fechando o intervalo entre fila e envio caso a
assinatura expire. Operações transmitidas continuam permitindo reconciliação
somente por consulta e preservação do recibo: uma assinatura expirada não pode
transformar consulta em novo envio. RLS e as verificações originais de tenant,
perfil, consentimento e documento não são substituídas pela regra comercial.

O proxy direciona visitas operacionais sem acesso à página de assinatura, sem
salvar navegação no banco. Checkout, perfil, login e leitura do histórico/documentos
próprios permanecem acessíveis. A leitura histórica não autoriza nova emissão.
Actions de emissão individuais, por relatório e homologação fazem a conferência
no servidor, com mensagem de contratação. POSTs não são redirecionados com seu
corpo para outra Action. Falha na leitura do acesso não concede permissão.
Cookies renovados são conservados no redirecionamento, e as respostas permanecem
privadas/no-store. A assinatura mostra a exceção na conta proprietária e não
oferece a ela um plano desnecessário.

## Validação

A suíte PostgreSQL executa as regressões históricas, concorrência e recuperação
até a versão29, aplica30 e então executa `tests/database/paid-issuance.sql` com
identidades sintéticas verificadas, assinatura e pagamentos sintéticos reais no
banco. Não enfraquece nem desliga os triggers30 para testar a regra nova. Cobre
owner sem plano, não proprietário sem plano e com10.000 créditos, teste/trial,
fatura ausente, reembolso, expiração, estados da assinatura, barreira de criação
de lote/empresa e barreira final de transmissão. Confere também admin por RPC,
permissões, e-mail/identidade confirmada e consumo `owner_exempt` sem gastar créditos.

Integrações das Actions exercitam recusa antes de trabalho privilegiado e os
fluxos positivos de revisão/nota avulsa; as fronteiras Auth/Stripe são sintéticas.
`tests/integration/paid-workspace-proxy.mjs` verifica contratação, exceções de
histórico/conta, falha de RPC, cookies e POST. Build, TypeScript, lint e unitários
completam a validação. Não criar usuários, assinaturas, pagamentos ou notas reais
para testar o bloqueio no projeto hospedado. A aplicação administrativa verifica
as definições anteriores e as permissões depois da migração, sem expor credenciais.

A migração30 foi aplicada administrativamente ao projeto hospedado e conferida:
proprietário vinculado, acesso sem assinatura, oito guards ativos, helper privado
e RPC exclusiva de leitura do próprio acesso. Não é necessário executar SQL
novamente. A verificação não criou contas, planos, pagamentos ou notas reais.
O teste concorrente adicional usa oito acionamentos sintéticos do trigger de
consumo e exige uma única isenção, sem excedentes nem consumo de créditos.
