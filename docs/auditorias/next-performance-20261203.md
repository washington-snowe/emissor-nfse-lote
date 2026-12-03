# Auditoria de desempenho Next.js — 03/12/2026

Modo: **audit**, aplicação inteira, 42 rotas; nenhuma alteração de código, dependências da aplicação ou publicação. Skill `next-bundle-optimizer` instalada localmente a pedido do usuário. O `skills-lock.json` corresponde apenas à instalação da skill.

## Baseline e método

- Next.js 16.4.6; captura `rex-audit-20261203-before`.
- `next analyze --output --snapshot rex-audit-20261203-before`: sucesso.
- Exportação com `pipefail`: `next analyze export --snapshot rex-audit-20261203-before | gzip > /tmp/rex-analyze-before.jsonl.gz`, sucesso.
- Schema: `next/analyze/graph-v1.schema.json` da instalação local. 3.806 identidades, 42 rotas, 49.073 registros de atribuição, 20.910 registros de saída.
- Métrica: bytes comprimidos **atribuídos pelo build**, deduplicando `(filename, source_path)` entre rotas. Não são transferências observadas, custo inicial garantido nem economia prometida. Variantes de identidade são preservadas; tamanhos por fonte não são multiplicados por identidade.
- Artefatos e scripts reproduzíveis: `/tmp/rex-perf-audit/` e `.next/diagnostics/analyze`. Exportação gzip mantida separada de qualquer futura captura depois.

## Candidatos e decisões

| Prioridade | Fonte/importador exato | Evidência de build | Próxima ação e verificação |
| --- | --- | --- | --- |
| 1 | `src/app/layout.tsx` → imports globais de Outfit e DM Mono | Outfit latin WOFF2 32.292 B; latin-ext 14.808 B. DM Mono latin WOFF2 14.820 B; WOFF 11.212 B; latin-ext WOFF2 9.552 B e WOFF 7.500 B incluídos no grafo | Avaliar imports limitados a latin/WOFF2, preservando acentos e caracteres usados. O navegador escolhe formato e unicode-range; não somar estes arquivos como se todos fossem baixados por visita. Comparar fontes realmente solicitadas e capturas de texto antes/depois. |
| 2 | `src/app/layout.tsx` → `globals.css` e `experience.css` | 9.303 B e 8.439 B comprimidos atribuídos, presentes nas 32 rotas com saída cliente | Separar regras exclusivas de landing e painel dos estilos comuns. Verificar cascade, layout, foco, menu, dialogs e reduced-motion em desktop/mobile. Não remover regras por busca textual isolada. |
| 3 | `quick-report-review.tsx` → `report-review-form.tsx` | 4.638 B e 6.007 B atribuídos, sem somar dependências comuns; revisão em importações/histórico, formulário também na nota avulsa | Separar editores opcionais das linhas visíveis. Não adiar indiscriminadamente o formulário: a revisão aparece imediatamente quando há relatório. Comparar todas as rotas afetadas e testar prévia, consentimento, campos, foco e emissão parcial sintética. |
| Rejeitado | `landing-pricing.tsx:readReport` e `report-preview.tsx` → import dinâmico `shopee-seller-csv.ts` → `csv-parse` | Parser 13.779 B atribuídos, wrapper 1.431 B; grupos async existentes | Já ocorre sob demanda após arquivo selecionado. Não apresentar esses bytes como carregamento inicial confirmado; não mover parse para servidor só para reduzir o gráfico. |
| Preservado | React DOM e runtime Next | React DOM 63.936 B atribuídos; polyfill 39.434 B aparece como saída não enumerável | Runtime compartilhado, sem substituição segura identificada. Polyfill legado não equivale a transferência em navegadores modernos. |

## Comunidades e corte dirigido

Propagação determinística de rótulos no grafo síncrono cliente emitido, simetrizado com arestas de peso unitário, ordem lexical, até 30 iterações: convergiu em 4; nove comunidades. Maior comunidade 226 módulos/273.550 B por fontes deduplicadas; runtime React conecta boa parte das features e impede interpretar a comunidade como chunk. CSS global, experience, painel e landing ficaram em comunidades isoladas de 9.303/8.439/7.492/7.469 B. Uma única ordem foi usada; estabilidade entre sementes não foi avaliada.

Alvo opcional investigado: formulário de revisão. Corte dirigido com 18 raízes (bootstrap + referências ECMAScript), todas as arestas síncronas e ciclos preservados. Capacidades: arestas entre módulos de aplicação = 1; runtime e ligação de raízes = 10.000. Fluxo/corte mínimo = 1: `quick-report-review.tsx [app-client]` → `report-review-form.tsx [app-client] <locals>`. Script e identidades completas em `/tmp/rex-perf-audit/cut.py` e `cut.json`. Trata-se de corte do grafo conhecido, não garantia de economia: fonte mostra que o alvo contém linhas e campos necessários na revisão inicial. O corte indiscriminado foi rejeitado por esse requisito. Uma separação de editores precisa de novo desenho de fronteira e captura depois. Em nota avulsa há outro importador; não inferir economia nessa rota a partir do corte de importações.

Fontes/CSS são candidatos de asset/cascade, sem corte de import ECMAScript proposto. CSV já possui fronteira async; nenhum novo corte indicado. Cobertura: entradas/grupos exatos nas 42 rotas; saídas cliente 347 exatas e 251 `not_a_chunk`, sem `unsupported` cliente. Há 105 ocorrências `unsupported` no servidor, fora da métrica cliente. Grupos render-dependent e async não provam pedidos iniciais. Atribuições de módulos concatenados e referências geradas nem sempre têm identidade individual em `output.modules`; conservar como lacuna para o scan abaixo.

## Client-dependency scan

Cada referência gerada abaixo é ligada ao importador pelo grafo síncrono. As fontes dos importadores foram consultadas para os imports de Actions. A identidade `data:` não oferece nomes individuais nem tamanho próprio no export; **não usar zero como tamanho**. O grafo aponta para o wrapper `next-flight-loader/action-client-wrapper.js`, consistente com referência remota, mas implementação e bytes não foram reconciliados individualmente no código emitido. Disposição: **unverified** dessa comprovação completa, não uma alegação de vazamento.

| Source + client importer | Emitted identity | Routes | Compressed bytes | Disposition + evidence |
| --- | --- | --- | --- | --- |
| src/components/auth-form.tsx → @/app/auth/actions | `[project]/src/app/auth/data:0402cc [app-client] (ecmascript) <text/javascript>` | /criar-conta, /entrar, /recuperar-senha, /recuperar-senha/nova | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/auth-form.tsx → @/app/auth/actions | `[project]/src/app/auth/data:23c438 [app-client] (ecmascript) <text/javascript>` | /criar-conta, /entrar, /recuperar-senha, /recuperar-senha/nova | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/auth-form.tsx → @/app/auth/actions | `[project]/src/app/auth/data:2ef519 [app-client] (ecmascript) <text/javascript>` | /criar-conta, /entrar, /recuperar-senha, /recuperar-senha/nova | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/workspace-shell.tsx → @/app/auth/actions, @/app/painel/navigation-actions | `[project]/src/app/auth/data:9b561a [app-client] (ecmascript) <text/javascript>` |  | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/auth-form.tsx → @/app/auth/actions | `[project]/src/app/auth/data:af6fb6 [app-client] (ecmascript) <text/javascript>` | /criar-conta, /entrar, /recuperar-senha, /recuperar-senha/nova | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/landing-eligibility.tsx → @/app/eligibility-actions | `[project]/src/app/data:8ab682 [app-client] (ecmascript) <text/javascript>` | / | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/app/painel/admin/release-form.tsx →  | `[project]/src/app/painel/admin/data:405e6a [app-client] (ecmascript) <text/javascript>` | /painel/admin | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/certificate-deactivate.tsx → @/app/painel/certificados/actions | `[project]/src/app/painel/certificados/data:02f96d [app-client] (ecmascript) <text/javascript>` | /painel/certificados | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/certificate-form.tsx → @/app/painel/certificados/actions | `[project]/src/app/painel/certificados/data:41b629 [app-client] (ecmascript) <text/javascript>` | /painel/certificados | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/subscription-plans.tsx → @/app/painel/conta/assinatura/actions | `[project]/src/app/painel/conta/assinatura/data:cbd09a [app-client] (ecmascript) <text/javascript>` | /painel/conta/assinatura | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/account-forms.tsx → @/app/painel/conta/actions | `[project]/src/app/painel/conta/data:0cb6de [app-client] (ecmascript) <text/javascript>` | /painel/conta/indicacoes, /painel/conta/login, /painel/conta/perfil | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/account-forms.tsx → @/app/painel/conta/actions | `[project]/src/app/painel/conta/data:7665d4 [app-client] (ecmascript) <text/javascript>` | /painel/conta/indicacoes, /painel/conta/login, /painel/conta/perfil | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/account-forms.tsx → @/app/painel/conta/actions | `[project]/src/app/painel/conta/data:b1609d [app-client] (ecmascript) <text/javascript>` | /painel/conta/indicacoes, /painel/conta/login, /painel/conta/perfil | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/workspace-shell.tsx → @/app/auth/actions, @/app/painel/navigation-actions | `[project]/src/app/painel/data:76b59a [app-client] (ecmascript) <text/javascript>` |  | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/company-form.tsx → @/app/painel/empresas/actions | `[project]/src/app/painel/empresas/data:8902b2 [app-client] (ecmascript) <text/javascript>` | /painel/empresas/[id], /painel/empresas/nova | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/company-form.tsx → @/app/painel/empresas/actions | `[project]/src/app/painel/empresas/data:f00ef1 [app-client] (ecmascript) <text/javascript>` | /painel/empresas/[id], /painel/empresas/nova | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/production-access-check.tsx → @/app/painel/importacoes/production-actions | `[project]/src/app/painel/importacoes/data:260e7c [app-client] (ecmascript) <text/javascript>` |  | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/quick-report-review.tsx → @/app/painel/importacoes/quick-actions | `[project]/src/app/painel/importacoes/data:40c7ee [app-client] (ecmascript) <text/javascript>` | /painel/importacoes, /painel/importacoes/historico/[id] | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/archive-import.tsx → @/app/painel/importacoes/actions | `[project]/src/app/painel/importacoes/data:4dba31 [app-client] (ecmascript) <text/javascript>` | /painel/importacoes/historico, /painel/importacoes/historico/[id] | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/quick-report-review.tsx → @/app/painel/importacoes/quick-actions | `[project]/src/app/painel/importacoes/data:7b5bdb [app-client] (ecmascript) <text/javascript>` | /painel/importacoes, /painel/importacoes/historico/[id] | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/quick-report-review.tsx → @/app/painel/importacoes/quick-actions | `[project]/src/app/painel/importacoes/data:ff6efe [app-client] (ecmascript) <text/javascript>` | /painel/importacoes, /painel/importacoes/historico/[id] | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/invoice-email-controls.tsx → @/app/painel/notas/email-actions | `[project]/src/app/painel/notas/data:1e7b22 [app-client] (ecmascript) <text/javascript>` | /painel/notas, /painel/notas/lotes/[id] | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/fiscal-controls.tsx → @/app/painel/notas/actions | `[project]/src/app/painel/notas/data:3c399d [app-client] (ecmascript) <text/javascript>` | /painel/notas, /painel/notas/lotes/[id] | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/fiscal-controls.tsx → @/app/painel/notas/actions | `[project]/src/app/painel/notas/data:3e2b5e [app-client] (ecmascript) <text/javascript>` | /painel/notas, /painel/notas/lotes/[id] | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/invoice-email-controls.tsx → @/app/painel/notas/email-actions | `[project]/src/app/painel/notas/data:7d02b6 [app-client] (ecmascript) <text/javascript>` | /painel/notas, /painel/notas/lotes/[id] | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |
| src/components/fiscal-controls.tsx → @/app/painel/notas/actions | `[project]/src/app/painel/notas/data:fee6af [app-client] (ecmascript) <text/javascript>` | /painel/notas, /painel/notas/lotes/[id] | Não isolados | unverified: referência gerada/wrapper; mapeamento por Action e bytes pendente |

## Suppressed matches

Catálogo público de preços (`src/lib/billing/catalog.ts`), labels de estado fiscal e schemas de edição são conteúdo intencional do navegador, não configuração secreta. `src/lib/imports.ts` e `shopee-seller-csv.ts` tratam o CSV escolhido localmente e são intencionais. Import `type` não constitui implementação enviada. React/Next client router e seu tratamento de Server Actions são runtime esperado. Não foi identificada nesta leitura evidência positiva de implementação Supabase administrativa, chave de Stripe, certificado ou chave privada no cliente; isto não certifica ausência global de vazamentos.

## Possible server-only leaks

Nenhum achado com propriedade de servidor **e conteúdo privado sobrevivente comprovados**. As 26 referências geradas acima permanecem lacunas de reconciliação; não classificadas como vazamentos apenas por nome ou presença de Action.

## Evidência de execução e limitações

Três GETs públicos via Python/HTTPS, sem autenticação: `/` retornou 200 e levou 2.003/905/826 ms até headers (mediana 905 ms); `/entrar` retornou 200 e levou 2.725/1.522/451 ms (mediana 1.522 ms). Totais: 2.159/1.095/968 ms e 2.733/1.534/464 ms. Incluem rede, proxy e TLS deste ambiente, não isolam processamento do servidor. Amostra pequena, não representa p95 nem usuários reais.

Playwright não pôde completar a navegação pública: conexão direta recusada; com proxy configurado ocorreu `ERR_CERT_AUTHORITY_INVALID`. TLS não foi desativado. Portanto não há LCP, INP, long tasks ou transferências de fontes/JS válidas nesta execução. Sem sessão do usuário, navegação autenticada e tempo das consultas do painel também não foram medidos. Request Insights não é reconhecido pela instalação atual; requisições passadas não podem ser recuperadas.

Conclusão: há candidatos concretos no build, principalmente CSS e fontes globais, mas a causa dominante da lentidão percebida permanece não comprovada. Próximo passo: medir o painel autenticado em navegador com TLS válido (Network e Performance), e então testar uma alteração por vez com captura depois. Nenhuma alteração de aplicação foi aplicada, nenhum teste emitiu notas, mensagens ou cobranças e não houve deploy.

## Execução autorizada — otimizações testadas

Após autorização do usuário, a execução passou a modo **fix**. A tentativa de separar regras de workspace do CSS global foi **revertida integralmente**: reduzia o CSS das páginas públicas, mas aumentava a contribuição do painel e, na variante de arquivo compartilhado, a soma por rota. A primeira tentativa também revelou diferenças na cascade. Foram comparadas telas e estilos computados em 1440/820/390/320 px; corrigir essas diferenças não foi suficiente para justificar o custo do novo arquivo. Os snapshots `rex-css-20261203-after`, `rex-css-20261203-accepted` e `rex-css-20261203-scoped` documentam tentativas; o nome “accepted” foi provisório e não representa o resultado final. Nenhum CSS de interface dessas tentativas foi mantido.

Mudança aceita: `src/app/layout.tsx` passa a importar `src/app/mono-font.css`, com as mesmas faces DM Mono 400, `font-display: swap`, famílias e Unicode ranges de `@fontsource/dm-mono/400.css`, usando os mesmos arquivos WOFF2 do pacote. Foram retiradas somente as alternativas WOFF. Outfit e seus subconjuntos permanecem intactos; ela já dependia de WOFF2. Não houve atualização de dependências, mudança de família, pesos, caracteres, dados privados, Actions ou fronteiras de confiança.

Captura final: `rex-font-20261203-final`; exportação válida em `/tmp/rex-analyze-font-final.jsonl.gz`. Uma captura intermediária teve mensagens internas de tracing do Turbopack; o build concluiu após invalidar o cache e uma captura final limpa foi gerada, sem usar a intermediária como evidência final.

| Métrica idêntica de build | Antes | Final | Diferença |
| --- | ---: | ---: | ---: |
| Contribuição cliente comprimida, `(filename, source_path)` único no app inteiro | 554.988 B | 536.240 B | −18.748 B |
| Contribuição cliente atribuída à landing, incluindo assets e saídas condicionais | 437.104 B | 418.356 B | −18.748 B |
| Mesma métrica em `/entrar` | 342.334 B | 323.586 B | −18.748 B |
| Mesma métrica em `/painel` | 348.692 B | 329.944 B | −18.748 B |

Esses valores não são JavaScript inicial nem transferência observada. Navegadores modernos já escolhiam WOFF2 e não baixavam as alternativas WOFF: a redução é no conjunto de assets gerados, sem ganho de latência ou LCP comprovado. A cobertura cliente final tem 347 ocorrências exatas e 189 `not_a_chunk`; a queda de 62 ocorrências corresponde às duas fontes removidas em 31 rotas. As referências geradas de Actions e as limitações de segurança da auditoria permanecem sem mudança; nenhuma implementação de Action foi alterada.

Verificação: build de produção e TypeScript aprovados; lint do layout aprovado. UI sintética cobre navegação, menu, revisão, edição/consentimento, notas e botões sem efeitos reais. No navegador local contra o build real, DM Mono carregou os mesmos dois arquivos WOFF2 para `emissão: ação, São Paulo, Œ Ł € 0123456789`; captura de glifos antes/depois com pixels idênticos. Nenhuma chamada de login, e-mail, cobrança ou emissão foi enviada. As métricas locais de carregamento não são comparáveis à rede de produção e não provam aceleração do painel autenticado. A lentidão percebida no painel continua exigindo uma captura autenticada de Network/Performance com TLS válido; esta mudança não é apresentada como solução comprovada dessa lentidão.
