# Desempenho da fila e do painel

Atualização de 02/12/2026. A mudança é de aplicação; não exige migração,
configuração nova ou contratação de infraestrutura.

O executor fiscal compartilha a leitura dos marcadores públicos de capacidade e
do contrato somente durante a própria execução. As consultas independentes são
paralelas. No fluxo da fila, inicia no máximo duas operações simultâneas e pode
processar até oito por execução, em ondas. Só reserva os trabalhos que consegue
iniciar imediatamente e exige pelo menos 35 segundos restantes para começar uma
onda. Prova de transporte, certificado, numeração, XSD, assinatura, intenção,
recibo, consumo e conclusão continuam individuais. Não há cache de A1 ou chave
privada entre notas, contas ou execuções. Os tokens transacionais continuam
protegendo cada operação; uma transmissão registrada não volta a POST.

O orçamento de trabalho continua em 45 segundos. A continuação pode usar a margem
até 55 segundos dentro do teto de 60 da rota, com timeout de até oito segundos.
O POST de continuação responde 202 antes de importar ou executar os processadores.
Os módulos pesados são carregados apenas no trabalho posterior à resposta.
A continuação dispensa as quatro consultas sequenciais de prontidão após cada
nota: uma última execução sem trabalho encerra a cadeia. O contador de até 500
execuções é preservado, assim como a prioridade de certificados, importação e
cobrança. PDF e provedores de e-mail mantêm seus limites próprios. Falhas na
continuação têm eventos sanitizados, sem tenant, URLs, corpos ou credenciais.
Leases, Cron e retomada manual conservam a recuperação de uma interrupção.

Na revisão, a leitura do relatório é deduplicada por `React.cache` somente dentro
da requisição autenticada, incluindo página e componente. Não é cache global de
clientes. O perfil existente não dispara uma segunda configuração automática.
Empresa, perfil, revisão, reservas e prontidão independentes são consultados em
paralelo; se o perfil muda durante a inicialização/ajuste de vigência, a prontidão
de produção é relida depois da mudança. Cabeçalhos e skeletons podem chegar antes
do restante da revisão. A página do lote também inicia leituras independentes
em paralelo. Autenticação e filtros de propriedade continuam no servidor.

A navegação aquece somente destinos de leitura após intenção de mouse ou foco,
com atraso de 100 ms, deduplicação por 30 segundos e limite de oito destinos no
componente. Não grava páginas ou expansão do menu no banco. Navegação cancela o
aquecimento pendente; a atualização de notas aguarda a transição anterior antes
de agendar outra atualização e cede à troca de página.

Botões mantêm caixa, raio e largura durante o carregamento. O texto dá lugar a
um spinner por crossfade de opacidade; não há recorte circular, blur ou morph.
A rotação respeita a preferência de movimento reduzido e o estado de espera
continua acessível a leitores de tela.

## Verificação

- O teste sintético do agendador com oito tarefas de 25 ms mediu cerca de 206 ms
  em série e 102 ms com duas tarefas simultâneas. Isso mede apenas o agendador,
  sem rede ou SEFIN; não é uma promessa de tempo fiscal real.
- `tests/integration/worker-throughput.mjs` cobre duas tarefas máximas, limites,
  orçamento antes de reservar outra onda, conclusão de ambas diante de erro,
  leituras de capacidade uma vez por execução e continuação após o corte de
  trabalho. `jobs-relay-route.mjs` confere autenticação, formato e resposta 202
  antes de carregar processadores.
- A integração real de preparação conserva duas consultas HEAD em produção,
  prova antes da reserva, um único POST e bloqueios de identidade ocupada,
  HTML/503 e dependências ausentes. A execução de recibo e recuperação mantém
  os testes existentes; fronteiras externas são sintéticas.
- A suíte PostgreSQL completa passou, incluindo concorrência de sequência,
  leases, transmissão única, consumo, envio e recuperação. Não houve SQL novo
  aplicado ao banco hospedado nem transmissão, mensagem ou cobrança real.
- Unitários: 223 aprovados e oito ignorados por dependências externas/privadas.
  Interface de relatórios e contas, corridas de navegação e botões em
  desktop/390/320 px passaram, incluindo movimento reduzido e área de clique
  estável. TypeScript, lint dos arquivos alterados e build passaram.

## Recuperação automática do lote confirmado — 03/12/2026

O agendador Supabase existente executava `private.tick_invoice_email()` a cada
30 segundos, mas sua condição só verificava e-mails prontos e o endpoint só
processava e-mails. Uma interrupção na cadeia fiscal podia deixar notas
confirmadas na fila até o Cron diário ou uma retomada manual. No diagnóstico
administrativo desta correção havia 14 operações de produção sem transmissão,
todas de relatório, aprovadas e já inscritas para entrega de e-mail.

`supabase/cron/workflow-worker.sql` atualiza o mesmo tick e o mesmo job nomeado,
sem criar outro agendamento, trocar segredos ou alterar operações. Acorda também
quando há trabalho fiscal vencido sem reserva ativa, incluindo recuperação de
reservas expiradas. `intervention` não é retomado automaticamente. Uma entrega
ativa não impede acordar a fila fiscal. Sem trabalho ou sem configuração válida,
não faz HTTP. O endpoint legado `/api/jobs/email` conserva seu segredo próprio e
passa a acordar o executor unificado após responder202, com os limites, leases,
provas fiscais, consentimento e transmissão única existentes. O Cron diário e a
continuação autenticada são preservados. Aplicar este script operacional somente
após o deploy desse endpoint; ele substitui o setup opcional antigo, cujo arquivo
preexistente do usuário foi preservado.

A confirmação de produção do relatório já inscreve a entrega atomicamente via
`enqueue_report_fiscal_production`. O worker gera os documentos somente após
comprovar autorização fiscal e materializa as entregas inscritas. O botão
redundante “Preparar entrega de e-mails” foi removido. Não inscrever destinatários
sem consentimento nem reenviar aceitação incerta; correção de e-mail inválido e
nova tentativa de uma falha explícita continuam disponíveis como exceções.
A nota avulsa conserva a escolha de envio e o destinatário confirmado.

Validação sintética: teste do endpoint comprova autenticação, resposta202 antes
do carregamento e acionamento do executor completo. PostgreSQL descartável testa
10 cenários do tick, inclusive fila fiscal sem e-mails, nenhuma tarefa, lease
ativo/expirado, intervenção, e-mail ativo, falta de segredo e permissões. HTTP
nesse teste é uma função stub que conta chamadas, sem rede. O agendador fiscal
existente continua passando seus testes de concorrência e continuação. Interface
verifica ausência do botão de preparação e altura comum das ações restantes.
Nenhum teste usa banco hospedado ou transmite notas/e-mails reais; a recuperação
das operações reais já confirmadas é uma etapa administrativa separada.
