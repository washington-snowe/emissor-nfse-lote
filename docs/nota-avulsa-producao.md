# Nota avulsa e revisão de emissão

Em 29/11/2026, a emissão individual foi restaurada em **Emitir → Nota avulsa**,
em `/painel/notas/nova`. A empresa acompanha a navegação existente. O estado
da revisão é local; abrir, fechar e editar o popup não grava preferências.

O formulário reutiliza o perfil fiscal da empresa e o modelo individual
existente. Valor, competência e referência não são lembrados como padrão.
O tomador inicial Shopee é editável e precisa corresponder à operação real.
A competência começa na data atual de São Paulo e pode ser alterada.

**Revisar nota** abre um resumo local de valor, competência, tomador, serviço
e entrega. O consentimento é desmarcado a cada reabertura. O envio exige
confirmação explícita e o ambiente escolhido pelo servidor. A solicitação
preserva seu identificador após falha. Outra nota recebe identificador novo
e referência vazia. Fechar para editar preserva os campos.

O envio por e-mail é opcional, exige endereço válido e confirmação no resumo.
Em homologação, usa somente o endereço de teste do servidor. Em produção,
autorização fiscal e entrega continuam etapas distintas. XML e DANFS-e ficam
disponíveis no painel após a autorização.

## Migração 27

`202611290027_restore_standalone_production.sql` acrescenta a RPC
`issue_standalone_for_environment`, concedida somente a service_role, e seu
marcador de disponibilidade. O consentimento individual fica no schema
privado, com RLS habilitada/forçada e sem grants diretos para clientes ou
service_role. A RPC deriva a propriedade pelo ator validado no servidor.

A migração já foi aplicada no projeto hospedado e as permissões foram
conferidas pela administração. Não é necessária execução manual adicional.

A fila preserva propriedade, perfil atual, prontidão de produção, limites,
escopos de pagamento, numeração, reserva, intenção única, reconciliação por
GET, franquia e cobrança existentes. O consentimento fica vinculado ao hash
imutável do lote. Não é fabricado um relatório para contornar os controles.

Quando solicitado, o consentimento de e-mail individual usa o hash do lote
no campo `production_batch_approvals.review_sha256`. Nos relatórios, esse
campo continua vinculado ao hash da revisão original. A confirmação fiscal
individual tem tabela própria e não depende do opt-in de e-mail.

A migração não transmite notas, envia e-mails nem modifica operações,
documentos, certificados, contadores ou confirmações antigas. Não repetir
migrações anteriores. Os testes não comprovam uma nova autorização fiscal
real: isso exige uma operação revisada e confirmada pelo usuário.

Não há deduplicação automática entre uma nota individual e uma linha de CSV
sem origem comum. O resumo orienta conferir o histórico e outros sistemas.

## Interface e testes

Os popups compartilham cabeçalho compacto, resumo, identificação, edição e
confirmação separada. Tabela e conteúdo rolam internamente. O rodapé permanece
acessível em celulares; fechar é bloqueado enquanto a confirmação está em curso.

Os testes de PostgreSQL cobrem propriedade, consentimento, perfil, prontidão,
valores exatos, entrega opcional, imutabilidade, modelos, contadores e oito
confirmações concorrentes do mesmo pagamento. Os testes de interface usam os
componentes reais com fronteiras sintéticas em larguras de 320 a 1440 px.
`tests/integration/standalone-actions.mjs` exercita a ação real com Auth,
banco, XSD e worker simulados. Nenhum teste emite ou envia mensagens reais.
