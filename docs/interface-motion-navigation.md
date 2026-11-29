# Interação e navegação do painel

Os botões usam `ActionLabel` para manter o tamanho do controle durante uma ação. O texto cede lugar a um indicador circular; a máscara do botão se fecha ao redor dele. Hover usa escala 1,025 e pressão 0,97, sem movimento de layout. `prefers-reduced-motion` remove escala, rotação e transições de máscara. Skeletons continuam reservados a conteúdo, não ao botão de acesso.

A navegação lateral mantém o layout montado. `WorkspaceRouteShell` registra uma transição somente em memória; os timers de atualização cedem a ela. Modificadores de teclado, abrir em outra aba e links nativos permanecem disponíveis. Nenhuma localização de página ou estado de animação é gravado no banco.

Retornos de importação e de verificação de produção não podem redirecionar/atualizar a tela depois da saída. A geração da solicitação invalida respostas tardias no cleanup; durante uma navegação pendente também se preserva o destino escolhido. Isso não desfaz uma operação já solicitada ao servidor. Diálogos nativos fecham no cleanup para liberar a camada modal.

Validação isolada, sem certificados, banco, e-mails ou emissão real:

```sh
node tests/ui/run-navigation-races.mjs
UI_TOOLS_DIR="$PWD/node_modules" node tests/ui/run-report-ui.mjs
npm run typecheck
npm test
npm run build
```

O teste de concorrência de interface cobre resposta tardia antes/depois do unmount, retomada dos timers e evento de visibilidade durante a navegação. Ele reproduz a falha no código anterior. Conferir também a navegação das três opções de Emitir para Início no build Next, em computador e celular; login/cadastro/recuperação, foco e movimento reduzido devem continuar acessíveis.
