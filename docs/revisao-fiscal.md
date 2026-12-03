# Revisão fiscal do relatório

## Uso

O fluxo principal agora é **escolher CSV → revisar no popup da importação → confirmar as notas prontas no ambiente exibido**. A escolha do CSV aciona a validação local e o salvamento privado do original, informado antes do upload. A página `/painel/importacoes?relatorio={id}` acompanha o processamento automaticamente e abre a revisão em um `dialog` modal nativo. Há uma única lista de notas, sem repetir a tabela do CSV acima. O histórico abre o mesmo componente de revisão, sem a sequência antiga de preparar, salvar, abrir e confirmar em páginas distintas.

O popup tem cabeçalho e confirmação fixos, com rolagem do conteúdo entre eles. Fora dele ficam apenas o resumo compacto e **Revisar notas**, para reabrir. Escape ou **Fechar revisão** não enviam nem salvam confirmação; desmarcam o consentimento e devolvem o foco ao botão de abertura. O modal torna o fundo inerte, bloqueia sua rolagem enquanto aberto e restaura o estado ao fechar ou desmontar. Durante atualização, ajuste de vigência ou confirmação em andamento, o fechamento fica bloqueado. A prévia local durante o upload automático não mostra uma segunda tabela; a conferência exclusivamente local continua disponível nas suas telas próprias. Os testes com 38 notas sintéticas cobrem rolagem interna, botão fixo, teclado, fechar/reabrir e ausência de notas enfileiradas nessas interações em 1440/820/390/320 px.

O modelo inicial de afiliados preenche tipo de comissão, referência do modelo, tomador Shopee cadastrado e uma nota por linha. Vendedores citados no arquivo não se tornam tomadores automaticamente. A data sugerida é o último dia do mês de conclusão, somente quando há um mês único e válido; meses misturados exigem ajuste. A sugestão é visível e editável: **não comprova a competência fiscal** e não muda `rows[].competence=null` no contrato da importação. Revisão anterior compatível tem suas escolhas preservadas. O titular confirma competência, tomador, valores e agrupamento no resumo antes de qualquer enfileiramento.

**Alterar dados** mantém os campos preenchidos e recolhidos, inclusive dados de exterior quando aplicáveis. Uma alteração desmarca a confirmação e exige atualizar a prévia. Não se solicita digitar uma referência de contador para usar o modelo; a referência automática identifica o modelo e a revisão pelo titular, sem afirmar orientação profissional inexistente.

Os dados disponíveis são preenchidos como candidatos. Documentos, nomes e e-mails podem ser corrigidos. Endereço estrangeiro, quando exigido pela identificação fiscal escolhida, é estruturado; o texto livre do CSV não é dividido por suposição. Ausência de NIF exige escolher o motivo publicado no XSD. Valores de comércio exterior são informados por linha, sem converter moedas nem repetir um valor padrão do perfil. Intermediário identificado é informado separadamente; retenção por intermediário exige seus dados.

O usuário escolhe uma nota prevista por linha ou consolidação de pessoas cujos dados completos são idênticos, dentro da mesma competência, comissão, moeda e perfil. País estrangeiro não transforma a tributação em exportação. Toda linha é preservada. Na revisão rápida, zeros, negativos, moeda diferente, precisão não atendida e outros dados inválidos deixam somente as linhas afetadas pendentes, sem descarte ou arredondamento automático. As demais podem formar uma seleção parcial após confirmação explícita.

A prévia automática é efêmera e tem `recipientRoleConfirmed=false`; não cria confirmação nem lote. **Revisei, confirmar e emitir em homologação** é a única ação final da interface, após marcar que revisou e autoriza o envio. O servidor relê relatório/perfil da sessão, reconstrói a prévia e compara seu digest com o exibido; só então gera snapshot confirmado, valida todos os XMLs, salva/confirma a versão e chama a RPC de enfileiramento existente. Os estados de banco permanecem distintos e auditados. Alterações posteriores continuam sujeitas aos guards de perfil e confirmação. Seleções parciais já aprovadas mantêm suas operações quando uma nova seleção cuida de linhas restantes, sem sobreposição; operações cuja transmissão começou mantêm seu conteúdo para consulta.

A solicitação mantém UUID em retries após perda de resposta. Se o salvamento da revisão já ocorreu, a repetição reconhece o conteúdo canônico idêntico e reutiliza a revisão. Enfileirar é idempotente por revisão/solicitação, além das reservas de origem existentes. Falha entre confirmação e fila não transmite notas; a mesma solicitação pode continuar sem criar outra revisão/lote. Outra sessão com conteúdo diferente exige atualizar a prévia. A UI informa se o envio de homologação está desativado no servidor, sem apresentá-lo como nota já emitida.

A caixa de revisão é selecionável mesmo quando existe uma pendência na prévia; só fica temporariamente desabilitada durante atualização ou confirmação em andamento. **Marcar a caixa não libera a emissão**: o botão final e o servidor continuam exigindo prévia válida, digest atual, competência vigente e dados sem alterações pendentes. A pendência aparece junto da confirmação, associada à caixa por `aria-describedby`, com atalho **Conferir prévia** que usa os campos efetivamente editados. A atualização desmarca a revisão ao iniciar e ao terminar, inclusive em falha; o estado de espera começa antes da transição React para impedir confirmar conteúdo antigo durante a requisição. O aviso `NFSE_HOMOLOGATION_ENABLED` não bloqueia marcar a revisão nem preparar lote; controla o envio pelo worker.

O motivo do bloqueio e o atalho de resolução ficam no rodapé fixo do modal (`#quick-review-hint`), junto da caixa e do botão final; não ficam escondidos no corpo rolável. **Conferir prévia** lê os dados efetivamente editados, sem enfileirar, e exige nova confirmação após a atualização. **Ver pendência de produção** apenas leva ao resultado/diagnóstico de acesso existente, sem repetir a consulta e sem liberar emissão. Vigência leva à seção de ajuste. Falhas na atualização preservam o formulário e aparecem no rodapé, mantendo o botão bloqueado. Regressões com checkbox marcado, edição pendente, falha de acesso em produção e erro de atualização cobrem 1440/390/320px, inclusive altura640px.

## Competência anterior ao cadastro do perfil

O modelo MEI inicial antigo podia usar o dia do cadastro como `valid_from`, bloqueando um relatório de mês anterior. O carregamento da revisão agora corrige esse caso por uma **nova versão**, sem mudar a competência, a configuração, a série ou o histórico. A correção automática exige: MEI, versão 1, referência exata de um dos modelos iniciais conhecidos, configuração idêntica ao padrão, vigência no dia da criação em São Paulo, abertura cadastral válida anterior à competência e consulta prévia sem operações fiscais da empresa. Usa a abertura como limite de aplicação do modelo, nunca como prova de SIMEI histórico. Perfis personalizados, outras versões, data inicial deliberadamente diferente da criação, parâmetros alterados ou abertura ausente não recebem essa correção automática.

Nesses outros casos, o resumo mostra as duas datas e oferece **Ajustar vigência**. O titular declara que os mesmos parâmetros já se aplicavam na competência exibida. A ação revalida sessão, empresa, perfil e digest da prévia bloqueada, exige essa declaração e recusa competência anterior à abertura conhecida, futura ou fora do período suportado. Salva a configuração original exata em nova versão com data inicial igual à competência, sem pedir redigitação de códigos e sem enfileirar. A prévia é reconstruída e a confirmação do lote fica desmarcada. Repetir uma solicitação já concluída apenas recupera a prévia atual.

A RPC `save_fiscal_profile` mantém o controle de versão e os eventos de auditoria. Um conflito não sobrescreve outra edição. Uma preparação concorrente e preparações anteriores continuam sujeitas aos guards de perfil atual da fila; assinaturas/intenção de envio e documentos existentes não são reescritos. A ação de confirmar e emitir faz leitura sem autocorreção: uma mudança de perfil exige novo digest e nova revisão. O erro de vigência continua existindo quando a configuração ainda não cobre a competência; não foi removido do backend nem das RPCs.

Testes cobrem a correção do modelo legado com abertura real, recusa de perfis personalizados/versões alteradas/operações existentes, horário próximo à meia-noite UTC, ajuste explícito, replay sem outra versão, isolamento e preservação da competência/configuração. PostgreSQL real acrescenta quatro verificações de histórico, hash e versão esperada dentro de transação descartável. A UI em 1440/390/320 px confirma ajuste sem digitar parâmetros, competência preservada, nova revisão exigida e nenhuma nota enfileirada por esse ajuste. Não há migração nova nem necessidade de executar SQL no projeto remoto.

## Integridade e dados

Migração `202611110009_report_reviews.sql`, posterior à migração 8. Tabelas e RPCs verificam propriedade derivada do usuário validado, perfil atual, arquivo/hash, soma exata e cobertura de cada linha uma única vez. As alocações por linha preservam também valores de comércio exterior, mesmo após consolidação. O snapshot é imutável e seu SHA-256 é calculado pelo PostgreSQL a partir da representação JSONB armazenada. A função de confirmação compara esse digest, versão atual e perfil atual sob bloqueio transacional.

Salvar dados diferentes cria nova versão. Uma versão anterior não pode ser confirmada depois disso; mudar o perfil fiscal também exige nova revisão. Repetir confirmação da mesma versão é idempotente. RLS permite somente leitura pelo dono autenticado; navegador não escreve snapshots nem confirmações diretamente. A referência fiscal é dado privado e não é copiada aos logs de auditoria, que guardam identificador do recurso/evento.

Ao reabrir uma revisão com o mesmo perfil, o formulário reaproveita os dados salvos e as alocações individuais. A caixa de conferência precisa ser marcada novamente. Mudança de perfil não reaplica valores de moeda de uma configuração antiga.

O CSV observado é um agregado mensal por loja. As chaves de origem preparadas combinam CNPJ emissor, plataforma, tipo do agregado, loja, mês de conclusão e moeda, sem usar valor ou hash do arquivo. Assim, reexportações com valores diferentes preservam o mesmo escopo. A migração 10 implementa reserva transacional desses escopos ao enfileirar e após conferir A1/acesso oficial. ID da loja continua não sendo ID de operação individual.

## Limites e verificação

- Revisão de até 500 linhas e snapshot normalizado de até 3 MB nesta etapa. Importações maiores continuam preservadas; o sistema informa o limite.
- Estrutura de até 500 XMLs verificada numa execução isolada de libxml2/WASM, com limite total de 4 MB, memória e prazo. O lote inteiro falha se qualquer XML não validar. Provas locais usam número 1 por arquivo, sem reserva de sequência, assinatura ou transmissão: nunca são documentos fiscais persistidos.
- Unitários verificam escolha explícita, identidades/endereço, ausência de arredondamento, consolidação, alocações, reexportação, dados desconhecidos e reabertura.
- Banco real: 27 asserções adicionais de isolamento, vínculo, cobertura, preservação monetária, versão, confirmação e auditoria. Oito preparações simultâneas geram uma versão; oito confirmações da mesma versão geram um registro. JWT dos testes é simulado somente no banco descartável.
- Novos unitários verificam preenchimento, prévia não confirmada, calendário da competência sugerida, digest, mudanças de perfil/dados, revisão anterior e rejeição de negativos, moedas incompatíveis e origens repetidas.
- UI usa componentes reais e ações de fronteira sintéticas: importação automática, formulário preenchido/recolhido, confirmação e envio numa ação, nonce preservado após falha, invalidação da confirmação após edição e valores visíveis no celular em 1440/820/390/320 px. Os controles completos/exterior anteriores permanecem testados. Não é prova de Auth, Vault ou homologação real.
- `UI_TOOLS_DIR=/tmp/emissor-company-ui/node_modules node --experimental-strip-types tests/integration/quick-review-actions.mjs` executa as ações/helper reais com fronteiras Auth/DB/Next/worker explicitamente sintéticas. Exercita ausência de confirmação, digest adulterado, perfil obsoleto, sessão/tenant estrangeiros, XSD inválido, falha na confirmação e perda de resposta após enfileirar: uma revisão e um lote são reutilizados. Cada leitura privada contém o tenant da sessão. O banco real separado continua cobrindo os guards e transações das RPCs.

Esta alteração reutiliza as migrações 3/8/9/10 já aplicadas; **não há nova migração**. Fila, sequência, assinatura, reconciliação, recibo e download mantêm seus guards. O contrato oficial já foi capturado; a verificação A1 automática está descrita em `verificacao-automatica-a1.md`. A homologação de uma nota e a liberação de produção continuam dependências reais; nenhum teste desta alteração enviou notas ou cobranças.

## Revisão em linhas e endereços opcionais — 01/12/2026

O popup conserva todas as linhas mesmo quando uma prévia não pode ser concluída.
Cada resumo mostra vendedor, tomador, valor, entrega prevista e uma indicação de
conferência. Expandir permite ver a pendência e editar os dados; competência,
tomador comum e agrupamento ficam em **Alterar dados**. A atualização da prévia
continua separada da autorização e sempre invalida o consentimento anterior.
Campos obrigatórios dentro de detalhes fechados são revelados pela validação
nativa, evitando bloqueio de foco invisível. Não há gravação de expansão no banco.

O endereço nacional opcional continua podendo ser omitido. O formulário também
permite omitir o endereço de uma pessoa no exterior identificada por `cNaoNIF`,
quando o motivo real de ausência do NIF for explicitamente escolhido. Não escolhe
esse motivo automaticamente, não inventa endereço e não descarta valores/linhas.
Quando há NIF, a obrigatoriedade permanece: RN DPS_NFS-e 261/E0242 exige endereço
no exterior para o tomador identificado por NIF e emitente CNPJ. A evidência do
XSD e do anexo oficial previamente capturado está em
`integrations/nfse/recipient-address.provenance.json`. A cardinalidade opcional
do XSD não substitui regras fiscais condicionais; não representa aceitação SEFIN.

Comércio exterior, moeda/valor por linha, identificação, perfil, consentimento,
XSD, prontidão de produção e confirmação dos destinos continuam sendo validados.
As mensagens por linha projetam apenas identificadores de campo reconhecidos,
sem retornar texto livre de exceções. Nenhum SQL, novo A1 ou emissão real é
necessário para validar esta alteração. Os testes usam dados sintéticos.


## Seleção parcial e exclusão de importação — 02/12/2026

A revisão rápida classifica cada linha como **Dados prontos**, **Precisa de
atenção** ou **Já preparada**. Expandir uma pendência revela o campo concreto a
corrigir. O resumo e o total contemplam somente as notas prontas. A confirmação
informa quantas serão preparadas e quantas linhas ficarão salvas, sem envio.
Atualizar a prévia pode conter campos incompletos: o servidor os classifica por
linha, sem permitir que a validação nativa de uma linha pendente impeça atualizar
as outras. Atualizar nunca confirma nem emite e desmarca o consentimento anterior.

A migração **28**, `202612020028_partial_reviews_and_import_archive.sql`, acrescenta
uma partição explícita e conferida no banco: cada linha original aparece exatamente
uma vez entre selecionadas, pendentes e já preparadas. Os valores do original não
são modificados; totais e alocações somam apenas as selecionadas. Reservas reais da
fila identificam as já preparadas no ambiente correspondente; não são estados
confiados ao navegador. O banco recompõe o escopo das selecionadas a partir do
original e recusa cobertura incompleta, sobreposição, falsa reserva ou soma errada.
As duas linhas de uma origem ambígua repetida ficam pendentes. Conflito de destino
na consolidação impede somente o grupo afetado. Falta de prontidão de produção,
perfil vigente, consentimento, configuração global de entrega ou limite de linhas
continua sendo uma dependência global, apresentada com seu motivo específico.

Depois de corrigir uma pendência, uma nova revisão prepara somente as linhas
restantes. Os lotes parciais já aprovados continuam sujeitos ao perfil atual,
consentimento e prontidão originais, mas uma revisão posterior de outras linhas
não os invalida. A RPC de recuperação consulta o lote original pelo usuário,
importação e UUID da solicitação; repetir após perda de resposta recupera esse
lote mesmo depois de suas linhas reservadas alterarem a nova prévia. Não repete
transmissões. Se a inscrição na fila de e-mail não concluiu, o mesmo consentimento
explícito permite retomá-la sem reenfileirar as notas.

**Excluir importação** aparece na lista de importações salvas e em seu detalhe,
com diálogo de confirmação. Exclui da lista por arquivamento, com RLS e auditoria;
não remove evidências fiscais, reservas de origem, notas, documentos ou lotes já
aprovados. Novas revisões/lotes da importação arquivada ficam bloqueados. Importar
o mesmo arquivo restaura o mesmo ID e preserva suas reservas, impedindo duplicação.
A UI explica esses efeitos antes de confirmar. Não é exclusão da conta ou dos
registros fiscais sujeitos a retenção.

Os controles **Retomar processamento do lote**, **Atualizar histórico** e
**Preparar entrega de e-mails** compartilham a mesma barra, altura, espaçamento
e raio. As expansões usam chevrons consistentes; erros permanecem junto da ação.

Validação: 223 testes unitários aprovados e oito ignorados por dependências
externas/privadas; suíte completa de banco PostgreSQL, concorrência e recuperação
aprovada, incluindo 27 asserções novas de seleção/arquivo/replay/isolamento.
Integração das ações usa fronteiras Auth/DB/worker sintéticas e cobre seleção
parcial, consentimento, XSD, sessão, tenant, exclusão e recuperação da inscrição
de e-mail. UI cobre desktop e celular, inclusive 320 px, com atualização sem
emissão, consentimento renovado, campos exatos, confirmação de exclusão e controles
alinhados. Nenhuma nota, mensagem ou cobrança real é gerada por esses testes.

## Polish aprovado do painel — 02/12/2026

A primeira proposta visual de Início, Notas, revisão e mobile foi a preferida
pelo usuário e autorizada para implementação. O rascunho posterior não foi
publicado; as capturas originais serviram como referência desta implementação. A aplicação mantém Outfit, branco e cinza neutro, ações principais em preto e estados fiscais com cores atenuadas.
Métricas foram agrupadas sem cartões individuais; gráfico e tabela conservam
os dados reais e deixam visível seu alcance. O bloco Últimos lotes lê somente
os três lotes mais recentes da empresa da sessão, com filtro explícito de tenant
e empresa, contagens agregadas por situação e relações protegidas por RLS.
As contagens não carregam todas as notas e não são truncadas pela paginação de
registros. O nome do arquivo vem da importação vinculada; quando o RLS não o
disponibiliza, usa “Emissão em lote”. Autorização é apresentada
como estado fiscal; não significa entrega de e-mail.

A busca e os botões de situação filtram somente as notas já carregadas na página,
com esse alcance indicado no campo e no contador. Não são busca global de todo
o histórico. Limpar restaura a lista, inclusive linhas canceladas; filtrar não
remove registros nem altera operações. Expansão, correção, retomada e downloads
mantêm os componentes existentes. Estados de filtro são locais ao componente e
não geram escrita no banco. O popup conserva validações, seleção parcial e
consentimento, com tipografia menor e ações alinhadas no desktop/mobile. O
botão Atualizar prévia no rodapé pertence explicitamente ao formulário de
edição via atributo `form`; o formulário de confirmação conserva seu próprio
submit e exige o consentimento atualizado. Os testes verificam que atualizar
a prévia não confirma ou enfileira notas.

O preview público do painel é regenerado dos mesmos componentes no build, com
dados sintéticos, inclusive para o novo bloco de lotes. Testes de UI em
1440/820/390/320 px cobrem filtros, limpeza, lista vazia, alcance, ausência de
efeitos fiscais, estados e overflow. A suíte completa de relatório/revisão,
unitários, TypeScript, lint e build passaram. Não há migração nova ou alteração
no processamento, assinatura, consumo ou envio de documentos nesta mudança.
