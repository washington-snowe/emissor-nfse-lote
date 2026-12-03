# Alertas operacionais e resumo de lote

O monitor é separado do executor fiscal. `private.tick_operational_monitor()` usa
os segredos já existentes no Vault e aciona `/api/jobs/email` com autenticação de
worker e o cabeçalho `x-rexnotas-monitor: 1`, a cada cinco minutos. Esse caminho
não chama o executor fiscal, não transmite notas, não reenvia documentos e não
faz cobranças. Instalar `supabase/cron/operational-monitor.sql` somente depois da
migração31 e da publicação do endpoint.

## Incidentes e aviso ao proprietário

- Lote fiscal de **produção** sem progresso real por15min e com trabalho vencido,
  incluindo reconciliação incerta. Alterar apenas a data de tentativa não conta
  como progresso. `blocked` e `intervention` exigem intervenção e não simulam fila
  automática em andamento.
- Entrega de produção recusada, bloqueada ou incerta; fila de entrega sem
  aceitação real por15min; nota autorizada inscrita para entrega, mas ainda sem
  registro de envio após15min.
- Evento Stripe live recebido há10min ainda sem conclusão; pagamento positivo
  registrado sem acesso válido; checkout live concluído/pago sem liberação. O
  último caso é verificado por GET na Stripe, com sessão, cliente e modo live
  conferidos. Cada execução examina no máximo um checkout dos últimos sete dias,
  iniciado há pelo menos10min, sem acesso, com intervalo de seis horas por sessão.
  Uma sessão nova pode ser verificada imediatamente. Checkouts abandonados ou
  não pagos não são tratados como pagamentos confirmados. Falha de leitura não
  inventa pagamento, não concede acesso e não apaga evidência anterior.

Há um incidente agregado por categoria, com contagem e datas, na tabela privada
com RLS. A consulta administrativa exige a identidade de administrador já
vinculada e verificada. O destinatário é derivado exclusivamente desse vínculo:
`whashingtonexpedito@gmail.com`. Formulários não escolhem destinatário.

O e-mail contém categoria, contagem e link administrativo. Não contém nomes de
clientes, CNPJ, XML, chaves, valores, anexos ou endereços de vendedores. Cada
invocação reserva no máximo um aviso, com token e prazo. Incidentes persistentes
podem receber lembrete a cada seis horas; uma recusa permite nova tentativa após
30min. Uma aceitação incerta ou uma execução interrompida após a reserva não
reenvia automaticamente, para evitar duplicação. Categorias novas têm prioridade
sobre lembretes. Uma reabertura respeita o intervalo do último aviso. A categoria
se resolve automaticamente quando deixa de satisfazer os critérios.

Os envios usam a configuração transacional existente. Sem configuração de e-mail,
os incidentes continuam disponíveis no admin. O monitor compartilha Vercel,
Supabase e provedores de e-mail com o produto: não substitui um monitor externo de
indisponibilidade total. A fila de verificações de pagamentos e a seleção de um
aviso por execução podem acrescentar atraso sob carga. Metadados de monitoramento
não modificam assinatura, pagamento, recibo fiscal, consumo ou acesso comercial.

## Resumo do lote

`fiscal_batch_summary(uuid)` agrega todas as operações do lote e confere o dono
pela sessão Auth no banco. Só `authenticated` pode executá-la, e outra conta não
pode consultar o lote. A tabela de detalhes continua limitada a500linhas, com
esse alcance explícito; os totais incluem o lote inteiro.

O resumo distingue autorização fiscal, processamento, necessidade de atenção,
cancelamento e aceitação dos e-mails pelo provedor. Uma nota autorizada inscrita
para e-mail, mas sem entrega materializada, permanece em preparação de envio.
Aceitação do provedor não significa chegada à caixa de entrada. Na nota avulsa,
o resumo respeita a opção de não solicitar e-mail.

A tela atualiza automaticamente enquanto existe processamento fiscal ou entrega
pendente: oito segundos inicialmente e30s depois das primeiras oito rodadas.
Abas ocultas e navegação em andamento não fazem consultas automáticas. Ao
terminar, o polling para; não há escrita de preferências de interface no banco.

## Validação

Testes locais usam PostgreSQL descartável e adaptadores explícitos de HTTP,
Stripe e provedores. Cobrem isolamento entre contas, lote de501notas, detecção,
resolução, deduplicação, concorrência de oito workers, tokens antigos, ausência de
reenvio incerto, sessão Stripe substituída e permissões. Interface conferida em
1440/820/390/320px, inclusive polling além do limite antigo e suspensão em aba
oculta. Não criar incidentes, notas, pagamentos ou e-mails sintéticos no projeto
hospedado para validar o monitor.

A migração31 foi aplicada administrativamente no Supabase em03/12/2026. RLS,
permissões dos RPCs e vínculo único do administrador foram conferidos; não repetir.
