# Handoff — App do Grupo Teagá

## Inventário de estoque da Autho VP (29/12/2026, função temporária)

Pedido do Thomaz: contar o estoque pelo app, às cegas, com duas contagens por local feitas por pessoas diferentes.

**Decisões do Thomaz (29/12/2026)**
- Contam-se todos os 2.307 itens da planilha, inclusive os 944 em TEMPORARIO.
- Qualquer e-mail liberado pode ser o 1º ou o 2º contador de qualquer local, nunca os dois no mesmo local.
- Estoque da Autho VP (o da CO foi transferido para a VP). A "QTD FINAL" da planilha não é usada.

**Implementado** (`backend/modules/inventario`, `frontend/src/bolso/Inventario*.tsx`, `inventarioApi.ts`)
- Acesso: login Microsoft do app, com lista própria de e-mails (`Pessoa`), porque quem conta pode não ter cadastro no
  financeiro. É a única área com permissão decidida aqui, e a única em que o app grava (só no banco dele). O servidor
  confirma o token no Supabase (`/auth/v1/user`) e guarda a resposta por 2 minutos na memória.
- O botão aparece só para os liberados: cartão na abertura, aba embaixo (grupo `inventario`, a última) e menu da
  conta.
- Contar (`#/inventario`): área → local → 1ª ou 2ª contagem. Vazio não é zero: só conclui com tudo preenchido. Cada
  número é salvo sozinho; sem sinal, fica no aparelho e vai depois. Produto fora da lista: código ou descrição.
- Às cegas no servidor: a resposta a quem conta não traz saldo, a outra contagem, quem contou nem o que a outra pessoa
  incluiu fora da lista. O responsável vê os resultados, então não faz a 1ª nem a 2ª, só a conferência.
- Conferência: aparece quando as duas contagens de um local terminam e algum item difere; só esses itens, sem os
  valores, e por quem não contou o local. Vale o valor da conferência; se não bate com nenhuma das duas, fica marcado.
- Resultado (`#/inventario/resultado`, só o responsável): diferenças, desvios contra o Omie, saldo do Omie sem
  contagem, contado sem cadastro no Omie, reabrir ou apagar contagem, liberar e-mails, encerrar e baixar a planilha.
- Oito localizações com erro de digitação foram juntadas à certa (`LOCAIS_CORRIGIDOS` em `planilhas.py`): 154 locais.
- O código casa com o Omie exato, depois sem pontuação, depois sem os zeros à esquerda que o Excel tira.
- Nada é gravado no Omie: sai uma planilha com a aba "Ajustes no Omie" para aprovar e lançar fora do app.

**Verificado (local)**: 123 testes (26 do inventário), ruff, `tsc -b`, build e oxlint. Ponta a ponta com a planilha real
num banco temporário e login falso: carga da lista em 1 s e do saldo (70.478 produtos) em 4 s, servidor em até 118 MB;
contagem com queda de rede e recarga da página; telas em 375 px sem rolagem lateral, com 944 itens. O login Microsoft
de verdade e o envio da planilha pela tela só dá para conferir depois de publicar.

**Para publicar**
1. Publicar o app (a migração `inventario.0001_inicial` roda no início). Nada muda no financeiro nem no Render.
2. No `/admin/` → Pessoas liberadas: criar os responsáveis, marcando "responsável".
3. O responsável entra no app → Inventário → Resultado e cargas → Cargas: carrega a planilha e libera os e-mails.
4. Parar entradas e saídas do estoque, contar, e no fim carregar o relatório de posição de estoque da Autho VP.

**Falta**
- Lançar os ajustes no Omie (fora do app, com aprovação) e, terminado o inventário, retirar a função.
- Limite: recarregar o app sem sinal não abre a contagem até a rede voltar; o que foi digitado continua guardado.
## Entrega 6: redesenho das telas no padrão do Vendas (18/12/2026)

O mesmo padrão do Vendas da Autho (PRs #30 e #31 do `tpinelli86/vendas`), para os três sistemas ficarem coerentes.
PR #1, mesclado e publicado no Render em 18/12/2026 (commit 69e0dc3). Só apresentação: leituras, endereços,
permissões e regras são os mesmos. Guia em `docs/ux/GUIA.md`; capturas de antes e depois do portfólio em
`docs/ux/telas/`.

- Base comum em `frontend/src/tema.css` (vem depois de `vitrine.css` e `bolso.css`):
  - tokens do Vendas;
  - letra de 15 px no computador e 16 px no celular;
  - rótulos sem caixa alta;
  - cartões com raio de 14 px;
  - no computador (≥ 961 px, com login), menu lateral azul e topo branco com o título da tela;
  - no celular, barra azul embaixo;
  - nunca texto verde sobre branco ("bom" é texto azul com ▲ verde).
- Peças comuns:
  - `Kpi`, com medidor (barra e traço verde da meta) e cartão `heroi`;
  - `Bloco` e `Lista`, esta em linhas nome · barra · valor;
  - `bolso/Graficos.tsx`: `GraficoColunas` (meta como traço, previsão como ponto, alerta com palavra, dica e
    "Ver como tabela"), `Medidor` e `Segmentos`.
  - Cada tela tem o próprio CSS (`dre.css`, `orcamento.css`, `projetos.css`, `vendas.css`, `metas.css`,
    `estoque.css`, `faixa.css`, `comites.css`, `assistente.css`).
- Telas repensadas:
  - DRE: budget, desvio e variação na tabela, e maiores desvios ao lado.
  - Orçamento: gráfico mensal com o orçado como traço; áreas e linhas lado a lado.
  - Projetos: gasto ÷ faturado só quando os dois contam desde o mesmo ano.
  - Vendas: herói do mês e gráfico do ano; a carteira em barra segmentada.
  - Metas: herói contra a meta e gráfico mensal.
  - Estoque: chegadas por semana e tabela; barras de composição no produto e nos pedidos.
  - Comitês: ranking por desvio; previsto × realizado em gráfico.
  - Assistente: no desenho do chat do Vendas.
  - Portfólio: ficha do item em duas colunas no computador.
- Comportamento novo, só de apresentação:
  - tocar num mês do gráfico de Vendas abre o mês;
  - no Assistente, a lista de conversas é lida ao abrir e Enter envia no teclado físico.
- CSS sem uso removido: cerca de 100 seletores de `bolso.css` e `vitrine.css`, o componente `Barra` e o token
  `--verde-texto`.

**Verificado**: `tsc -b`, oxlint e build; portfólio em 1366 e 390 px com o build servido pelo Django local (banco
local); produção servindo o tema novo depois da publicação.

**Falta**
- Conferir com login as telas com login: DRE, Orçamento, Projetos, Vendas, Metas, Estoque, Pedidos, Comitês e
  Assistente. Foram feitas pelo código; localmente o login fica desligado porque o `.env` não tem
  `SUPABASE_URL`/`SUPABASE_CHAVE_PUBLICA` nem `FINANCEIRO_URL`. Os pontos mais prováveis de ajuste são a largura das
  tabelas no computador e a altura do Assistente.
- Confirmar com o financeiro a conta da carteira em Vendas (em dia = total − previsão vencida − sem previsão).
- DRE em 12 meses sem gráfico mensal: a leitura `app/bolso/dre/` só traz o total dos 12 meses por linha. Para o
  gráfico, o financeiro precisa mandar a série por mês (real e budget).

## Entrega 5.3: aba Assistente (18/12/2026)

Porta para o assistente do Vendas (o único). `api/vendas/<caminho>` em `modules/bolso/vendas.py` repassa ao Vendas com
o token da própria pessoa e `X-Canal: app`, sem chave deste app. Passam só `assistente/mensagens/` (POST, texto até
8000, arquivo até 15 MB, multipart remontado) e as leituras `assistente/estado|conversas|conversas/<id>|pdf-pedido/`.
Nada fica guardado aqui: a conversa fica no Vendas e aparece na tela de lá com o canal "app".

- Quem vê: o campo `assistente {ligado, so_tecnico}` do `/api/app/bolso/eu/` (Financeiro, commit f81f9d5, papel
  Técnico). Sem esse campo publicado, nada aparece.
- Vendedor, assistente de vendas e técnico: aba Assistente. Direção e gestor comercial (vêem o Resultado): botão no
  topo, para não passar de 5 abas.
- Técnico: sem aba Pedidos, sem anexo, estoque sem a troca para pedidos.
- Ficha do produto: "Perguntar ao assistente" abre a conversa com a pergunta escrita.
- "Abrir a precificação" (ação do Vendas) não abre tela aqui: avisa que a precificação fica no Vendas. O PDF do pedido
  abre pelo link temporário.
- Variável nova: `VENDAS_URL` (https://vendas-autho.onrender.com, já no render.yaml).
- Verificado: pytest (85), ruff, tsc, oxlint, build; navegador em 375 px com dados simulados (vendedor, Direção,
  técnico). Falta: testar com o login real depois que o Vendas (PR 32) e o Financeiro (f81f9d5) forem publicados.

## Entrega 5.1: abas por perfil (18/12/2026)

Desenho aprovado pelo Thomaz em 18/12/2026: https://claude.ai/artifact/1xRbPXoiyVJL5MRJdeLH3V ("5 abas, desde que os
dados sejam os mesmos e estejam todos lá"). Só o app mudou: as telas e as leituras são as mesmas; as abas de baixo as
agrupam, a partir do que o financeiro já devolve em `/app/bolso/eu/` (`frontend/src/bolso/Comum.tsx`: `gruposDe`,
`partesDe`, `TrocaDoGrupo`).

- Visão completa (Direção, Controladoria, Gerência): Portfólio · Estoque · Vendas · Resultado · Comitês (eram 7).
  Vendas tem "Vendas | Metas" no topo; Resultado tem "DRE | Orçamento | Projetos" (o "Gastos | Projetos" de dentro do
  Orçamento virou a terceira parte). Os pedidos de venda continuam dentro do Estoque, como antes.
- Os demais: os pedidos de venda saem do Estoque para a aba Pedidos (`#/pedidos`; o pedido abre em
  `#/estoque/pedido/<n>`, que acende Pedidos). O vendedor (só os números dele) tem "Minha meta" com "Meta | Minhas
  vendas"; vendedor fica Portfólio · Estoque · Pedidos · Minha meta. Gestor comercial: Portfólio · Estoque · Pedidos ·
  Vendas · Resultado. Gestor de área: Portfólio · Vendas · Resultado.
- Links antigos (`#/dre`, `#/orcamento`, `#/metas`, `#/vendas`, `#/estoque/...`, `#/orcamento/projetos/<e>/<c>`)
  continuam abrindo; a troca no topo some no detalhe (produto, pedido, projeto, comitê).

**Verificado (local)**: `tsc -b`, build e oxlint; telas em 375 px com um servidor falso que só devolve o perfil
(as leituras dão "sem dados"): vendedor (4 abas, "Meta | Minhas vendas", Estoque sem a troca, Pedidos) e Direção
(5 abas, "DRE | Orçamento | Projetos", "Vendas | Metas", Estoque com "Estoque e a chegar | Pedidos de venda"). Não
conferido com dados reais nem com o login de verdade.

## Entrega 5.2: consulta técnica para o assistente do Vendas (18/12/2026)

Decisão do Thomaz em 18/12/2026: um só assistente, o do Vendas (guarda as conversas, WhatsApp depois); o técnico daqui
vira ferramenta dele. `POST /api/assistente/consulta-tecnica/` com `Authorization: Bearer <CHAVE_CONSULTA_TECNICA>`
(chave de serviço: no WhatsApp não há login da pessoa; o JWT da pessoa não abre a rota) e
`{"pergunta", "contexto"?, "marca"? ("lenze"|"omron"), "email"?}` → `{"resposta", "fontes": [{titulo, documento,
pagina, marca}], "uso": {entrada, saida}}`. O técnico roda sem a ferramenta de estoque (o Vendas tem a dele) e sem
falar de preço; nada é guardado aqui. Sem a chave ou sem o Claude ligado: 503.

**Verificado (local)**: 69 testes (novos: chave exigida, JWT recusado, corpo inválido, sem estoque, fontes e uso),
ruff. **Para publicar**: `CHAVE_CONSULTA_TECNICA` no Render do `teaga-app` e a mesma no `vendas-autho`, com
`URL_DO_APP`.

**Próximas (mesmo desenho)**: aba Assistente (porta do assistente do Vendas, que está sendo consolidado em outra
sessão no Vendas), cotações do Vendas em Pedidos e comissão estimada na Minha meta (repasse ao Vendas, primeira vez
com POST); papel técnico no financeiro (sessão própria, aguardando). Contrato em
`~/Library/Application Support/Claude/side-session-notes/local_c7b270dd-89bc-4acd-82fc-1be8703eff51/contrato-assistente-consolidado.md`.

## Entrega 4: comitês de Projetos e de S&OP (29/11/2026)

Desenho aprovado pelo Thomaz em 29/11/2026: https://claude.ai/artifact/7Ez5Sfv3jDVsfAMpCnVo7S. Só leitura e só o que foi
fechado no financeiro; nada se digita no app.

**Implementado**
- Aba "Comitês" (`#/comites`, a última das abas), para quem vê algum comitê no financeiro: Projetos (Direção,
  Controladoria e papel Portfólio) e S&OP (Direção, Controladoria e papel S&OP). "Projetos | S&OP" no topo só para quem
  vê os dois. A Direção fica com 7 abas: com 7, o rótulo fica um pouco menor e cabe em 375 px.
  Tela em `frontend/src/bolso/Comites.tsx`, carregada só quando usada.
- Comitê de Projetos (`#/comites/projetos[/<reunião>]`): troca por reunião (quinzenal), só as fechadas; 4 números
  (faturado e gasto no mês, a investir, desvio da base 0 com quantos projetos acima), projetos detalhados com desvio
  em cor, avanço e alerta, e os pequenos projetos numa lista à parte. Projeto
  (`#/comites/projetos/<reunião>/<projeto>`): contrato, a faturar, total e desvio (com a variação desde a reunião
  anterior), avanço, alertas, custos por componente (toque abre CMV, provisão, a aprovar, RCs e CMV não planejado), o
  que mudou desde a reunião anterior, faturamento previsto × realizado, pedidos, cronograma (a imagem só abre quando
  pedida, pode ter 3 MB), observações e "Acumulado de hoje ›".
- Convive com a tela Projetos (Orçamento › Projetos) sem repetir números: o comitê mostra o que a reunião viu; a tela
  Projetos, o acumulado de hoje. "Acumulado de hoje ›" abre `#/orcamento/projetos/<empresa>/<código>` (a tela Projetos
  já com o projeto aberto) e o projeto na tela Projetos ganha "Última reunião: R12 · desvio … ›" para quem vê o comitê.
- Comitê de S&OP (`#/comites/sop[/<AAAA-MM>]`): só os meses fechados; recorte (Autho BR por padrão, unidades, equipes,
  vendedores); 4 números (faturado × orçamento vigente, vendido × planejado, carteira com o previsto no mês, em
  atraso); faturado × orçamento por marca com o comentário do comitê; e cada parte do PDF numa folha que sobe de baixo
  (vendas × planejamento, projeção, previsão e atrasos, refaturamentos, devoluções, fornecedores atrasados, lead time),
  com os comentários.
- Seta de voltar só no detalhe do projeto; trocar de comitê, reunião ou mês não é "entrar".
- Repasse (`modules/bolso`): liberadas `app/bolso/comites/(projetos|sop)/` e
  `app/bolso/comites/projetos/<n>/<n>/(cronograma/)`. Fechar e reabrir comitê não passam (testado).
- No financeiro (branch `app/comites`): botão "Fechar o comitê" no S&OP, foto da reunião de projetos com a
  configuração do dia e as rotas de leitura (ver o HANDOFF de lá).

**Verificado (local)**: 54 testes no app (novos: rotas dos comitês passam; fechar comitê e caminho fora da lista não),
ruff, `tsc -b`, build e oxlint. Ponta a ponta com financeiro local (branch `app/comites`) num banco vazio com dados
fictícios (3 reuniões, a última aberta; S&OP de setembro e outubro fechados) e sessão de teste assinada por segredo
local: telas em 375 px sem rolagem lateral, como Direção (7 abas, Projetos e S&OP) e como papel Portfólio (só
Portfólio e Comitês, sem S&OP). Não conferi com os dados reais: a leitura da cópia local de produção foi bloqueada
nesta sessão. O login Microsoft de verdade só dá para conferir depois de publicar.

**Para publicar**
1. App primeiro (ele só mostra a aba quando o financeiro a devolver em `/app/bolso/eu/`).
2. Financeiro depois (branch `app/comites`: migração `sop.0004_comite_fechado`, rotas `api/app/bolso/comites/...` e
   `api/sop/comite/<mês>/(fechar|reabrir)/`).
3. Fechar no financeiro o comitê de S&OP de outubro (ou o último apresentado) para ele aparecer no app.

**Falta**
- Conferir com dados reais depois de publicar: as reuniões de projetos já fechadas aparecem, mas com o budget, a base 0
  e a situação do cadastro atual (a foto só passa a guardá-los nas reuniões fechadas daqui para frente).
- Os comitês de S&OP anteriores à entrega não têm foto: só aparecem se alguém os fechar agora (com os números de hoje).


## Todo o cadastro da Autho e famílias (28/11/2026)

- Decisão do Thomaz: todo o cadastro da Autho vai ao portfólio, não só o vendido em 12 meses. A migração
  `0003_publica_todo_o_cadastro_da_autho` publica o que estava em rascunho; a importação cria já publicado. Quem
  despublicar no admin continua despublicado (a importação não republica). Descontinuado em todas as bases segue fora.
- Famílias: a família do Omie (a da base VP quando as bases divergem; a importação já escolhe assim), com o nome limpo
  ("Fluke - POM: acessórios da Pomona" → "Acessórios da Pomona"). A página da marca mostra as famílias como etiquetas
  (`/api/vitrine/familias/?marca=`), e a busca filtra por `familia` ("-" = sem família, mostrado como "Outros").
  Limite conhecido: na Festo, 19 mil itens estão em "Outros Equip Pneumaticos" e quase 5 mil sem família no Omie.

## Entrega 3.2: compras não aprovadas e pedidos na tela do produto (02/12/2026)

O financeiro (D145, 02/12/2026) passou a contar como "a chegar" só o pedido de compra aprovado no Omie (etapa 15). O
pedido em aprovação ou reprovado (etapa 10, o Omie não separa) e a requisição vêm à parte, em `nao_aprovadas`, e o item
de venda que depende deles ganha a situação `nao_aprovada`, sem data.

- Aba Estoque: bloco "Compras ainda não aprovadas" no fim de "Estoque e a chegar" (5 primeiros e "Ver todas") e na tela
  do produto, com o pedido ou "Requisição", o cliente quando o follow-up liga, a unidade e "sem data".
- Pedidos de venda: situação "compra não aprovada" (etiqueta amarela), grupo próprio depois de "Sem estoque nem
  compra", "Sem data: compra ainda não aprovada" e o número "Sem data" (sem compra ou compra não aprovada) no lugar de
  "Sem compra"; no item, o pedido de compra sem data. A faixa da ficha do portfólio diz "compra não aprovada".
- Tela do produto ganha "Pedidos de venda com este produto" (até 5, a mesma leitura da ficha do portfólio), como a
  tela Planejamento > Estoque do financeiro.
- Funciona com o financeiro de antes e de depois do D145 (sem as chaves novas, o bloco não aparece). Nenhuma rota nova
  no repasse.

**Verificado (local)**: `tsc -b`, build, oxlint; testes do app. Telas em 375 px contra o financeiro local no commit do
D145 (976423a), na cópia local com dados reais: 6 itens em compra não aprovada (PC 3488 da Autho VP), resumo e tela do
produto sem rolagem lateral. Nenhum pedido de venda da cópia local cai em `nao_aprovada`, então essa etiqueta só foi
vista no código e no build.

## Entrega 3.1: quando cada pedido de venda fica pronto (29/11/2026)

Pedido do Thomaz: "o importante é saber quando um pedido será entregue", cruzando pelo pedido/cotação e não só pelo
produto.

- Aba Estoque ganha "Estoque e a chegar | Pedidos de venda". Pedidos de venda: os pedidos em carteira (vendidos e não
  faturados, as etapas da tela Vendas) com 4 números (meus pedidos ou pedidos em carteira, prontos, atrasados, sem
  compra) e a lista agrupada: sem estoque nem compra primeiro, depois atrasados, a caminho e prontos.
- A busca aceita o número do pedido ou da cotação ("10534", "671/1"): aparece "Pedidos de venda" acima dos produtos.
- Tela do pedido (`#/estoque/pedido/<número>`): "Pronto em dd/mm" (quando o último item chega na Teagá), a previsão de
  faturamento do Omie (avisa quando o material chega depois dela), itens com a situação (na Teagá, a caminho,
  atrasado, sem compra) e, tocando, o pedido de compra, o status no follow-up e a data.
- Ficha do produto da Autho: abaixo do estoque, os pedidos em carteira com aquele produto ("Pedido 11075 · cliente ·
  chega 13/11"), até 5; o vendedor vê os dele.
- Como o item fica pronto (no financeiro): linha do follow-up da mesma cotação e do mesmo código ligada ao pedido de
  compra em aberto → data dela; follow-up "Recebido" ou "Estoque/…" ou saldo físico no Omie suficiente → na Teagá;
  saldo menor → falta parte; nada disso → sem compra. O vendedor só vê os pedidos dele (a mesma regra da tela Vendas).
- Repasse: liberadas `app/bolso/estoque/pedidos/` e `app/bolso/estoque/pedido/`.

**Verificado (local)**: 47 testes no app, 663 no financeiro (6 novos: pronto quando chega o último item, situações e
ordem, busca e unidade, vendedor só os dele, rotas, pedidos na ficha), ruff, `tsc -b`, build e oxlint. Na cópia local
com a carteira e o follow-up reais, 269 das 276 linhas abertas do follow-up casam com pedidos em carteira pela
cotação; telas conferidas em 375 px como vendedor (27 pedidos dele) e como Direção (ficha com o pedido do cliente).
O saldo completo do Omie só existe no servidor: localmente muitos pedidos aparecem "sem compra" porque o item sairia
do estoque.

## Entrega 3: estoque e "a chegar" (28/11/2026)

Desenho aprovado pelo Thomaz em 28/11/2026: https://claude.ai/artifact/9knrcdfTCGkP3weGmvGz6V. Só a Autho (VP e CO);
vê quem tem visão completa ou algum papel na Autho no financeiro; só quantidades; o vendedor vê o nome do cliente só
nas chegadas dele; follow-up de Compras com mais de 7 dias ganha aviso amarelo.

**Implementado**
- Aba Estoque (`#/estoque`, `#/estoque/<código>`), logo depois do Portfólio nas abas de baixo, carregada só quando
  usada (`frontend/src/bolso/Estoque.tsx`):
  - abertura: busca por código ou nome (com ou sem hífen), unidade (Toda a Autho, Autho CO, Autho VP), 4 números
    (códigos com saldo, a chegar, chegam em 7 dias, atrasados), de quando é o dado (amarelo se o follow-up está velho)
    e tudo o que chega por semana, atrasados primeiro (5 e "Ver todos os atrasados"), com Livre, Já vendido e Atrasado;
  - produto: disponível, reservado, chega livre e chega vendido; saldo por base; cada chegada com data, livre ou de
    quem é; tocar abre pedido, quantidades pedida e recebida, status do follow-up, etapa no Omie, cotação e vendedor.
- Ficha do produto da Autho no portfólio: para quem entrou e tem a aba Estoque, uma faixa "● N em estoque em …" e
  "+N livres chegam em dd/mm" (só o livre conta como promessa), ou "Sem estoque · consultar Compras", com "ver
  estoque ›" (`FaixaEstoque.tsx`). A API aberta `/api/vitrine/` não mudou: nada de estoque sem login.
- Repasse (`modules/bolso`): liberadas `app/bolso/estoque/` e `app/bolso/estoque/(busca|produto|fichas)/`.
- No financeiro (branch `app/estoque-a-chegar`): leitura diária do saldo e dos pedidos de compra de revenda da Autho,
  ligação com o follow-up e as rotas (ver o HANDOFF de lá).

**Verificado (local)**: 45 testes no app (novos: rotas de estoque passam, rota fora da lista não, a busca e o código vão
inteiros), ruff, `tsc -b`, build e oxlint; 657 testes no financeiro. Ponta a ponta: financeiro local numa cópia de
produção (usuários e papéis reais), planilha de follow-up real de 18/11, pedidos de compra da última leitura local e
uma amostra real de saldo da Autho VP; app local com sessão de teste assinada por segredo local; telas em 375 px sem
rolagem lateral, como Direção (6 abas, todos os clientes) e como vendedor da Autho VP (4 abas; nome do cliente em 29
das 196 chegadas vendidas, as dele); sem login a faixa da ficha não aparece. O login Microsoft de verdade e o saldo
completo do Omie só dá para conferir depois de publicar (não há chave do Omie fora do servidor).

**Para publicar**
1. App primeiro: ele só mostra a aba quando o financeiro a devolver em `/app/bolso/eu/` (o app antigo, ao receber
   uma aba que não conhece, mostraria um botão sem nome).
2. Financeiro depois (branch `app/estoque-a-chegar`: migração `actuals.0037`, rotas `api/app/bolso/estoque/...`).
   Em seguida, no Shell do financeiro: `python manage.py rotina_omie --so estoque` (ou esperar as 6h).

**Falta**
- Conferir com o saldo e os pedidos completos do Omie depois de publicar (os números locais usam uma amostra).
- Multh e B&S (estoque de projeto e matéria-prima, outra lógica); valor do estoque para a direção (fora por ora).

## Entrega 2: login Microsoft e Financeiro no bolso (28/11/2026)

Navegação e login aprovados pelo Thomaz em 28/11/2026 (esboços: https://claude.ai/artifact/G77kDM2UKvBs7NW2qwQJju).

**Implementado**
- Entrada: o app continua abrindo no portfólio, sem login. No topo, um "Entrar" discreto; depois do login, as iniciais
  da pessoa (toque: nome, e-mail e Sair). Abas embaixo só para quem entrou: Portfólio · DRE · Orçamento · Metas ·
  Vendas, só as que o financeiro libera (vendedor: Portfólio, Metas e Vendas). Somem na ficha do produto, que tem a
  barra "Enviar ao cliente". Rotas `#/dre`, `#/orcamento`, `#/metas`, `#/vendas`, `#/entrar`.
- Login: o mesmo Supabase do financeiro (provedor Microsoft, contas da empresa), fluxo PKCE (a volta traz `?code=` e
  não mexe nas rotas `#/`). `GET /api/bolso/configuracao/` dá ao navegador só o endereço e a chave pública do Supabase
  (`SUPABASE_URL`, `SUPABASE_CHAVE_PUBLICA`); sem eles o "Entrar" nem aparece. A biblioteca do login e as telas novas só
  são baixadas quando usadas: o portfólio aberto não ficou mais pesado.
- `modules/bolso`: `GET /api/financeiro/<caminho>` repassa ao financeiro o token da própria pessoa, só GET, só uma
  lista fechada de leituras (`app/bolso/...`, `acompanhamento-orcamento/<ano>/`, `vendas/...`). Sem a chave de serviço,
  sem banco, `no-store`, sem registrar o corpo. Gravar pelo app é impossível. O service worker não guarda nada disso.
- Telas (celular primeiro, 4 números grandes em cima e o detalhe embaixo), em `frontend/src/bolso/`:
  - DRE: troca de mês deslizando ou nas setas; Mês, Acumulado e 12 meses; empresa ou consolidado no menu que sobe de
    baixo; toque na linha mostra budget, diferença, variação e p.p.
  - Orçamento: filtros (ano, empresa, área, meses) no menu de baixo, etiquetas com ×, favoritos guardados só no
    aparelho; por mês, por área (toque filtra) e por linha da DRE, com a marca de onde o ano deveria estar.
  - Metas: meta × faturado, falta e quanto precisa por mês até dezembro contra a média do ano; por empresa, com os
    vendedores; o vendedor vê a dele.
  - Vendas: Resumo (faturado, vendido × S&OP, carteira, budget e necessário por dia útil), Semanas (faturado na semana,
    por dia, carteira por semana de previsão), Carteira (por mês de previsão e maiores pedidos), Clientes (clientes,
    marcas ou projetos e vendedores, faturado ou vendido) e Ano (budget, faturado, S&OP e vendido). O vendedor vê só o
    que é dele.
- O que o financeiro devolve fica só na memória enquanto o app está aberto; "Sair" apaga a sessão do aparelho.
- Cada tela mostra, numa linha pequena embaixo dos filtros, de quando é o dado e qual budget vale (ex.: "Realizado
  até outubro · lido do Omie hoje às 06:00 · Budget: Original vigente, com os ajustes diretos"), vindo do financeiro.

**Verificado (local)**: 34 testes (9 novos do repasse: token da pessoa e não a chave, filtros repassados, só a lista,
nada além de GET, sem login não sai, status do financeiro, financeiro fora do ar), ruff, `tsc -b` + build, oxlint.
Ponta a ponta: financeiro local (branch `app/financeiro-no-bolso`, dados fictícios) + servidor do app + telas, com
sessão de teste assinada por um segredo local; conferido em 375 px como Direção (DRE e acumulado batem com o
acompanhamento do financeiro) e como vendedor (só as abas e os números dele; DRE fechada); sem rolagem lateral.
O login Microsoft de verdade só dá para conferir depois de publicar (passos abaixo).

**Para publicar**
1. Financeiro primeiro (rotas `api/app/bolso/...`).
2. Supabase do financeiro → Authentication → URL Configuration → Redirect URLs: incluir
   `https://<endereço do app>/portfolio/` (o retorno do login). Nada muda no registro da Microsoft.
3. Render, serviço `teaga-app`: `SUPABASE_URL` e `SUPABASE_CHAVE_PUBLICA` com os mesmos valores do financeiro
   (`VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`). `FINANCEIRO_URL` já existe.
4. Entrar com a conta da empresa e conferir as abas de cada papel.

**Falta**
- Login Microsoft de verdade em produção (depois dos passos acima).
- "12 meses" da DRE só aparece quando o realizado do ano anterior estiver completo no financeiro.
- Vendas: ainda fora da versão de bolso as comissões, prazos, estados, evolução do orçamento e notas fora do
  faturamento da tela do financeiro.

## Entrega 2.1: detalhe das telas do Financeiro no bolso (28/11/2026)

Pedido do Thomaz: trazer do financeiro o que faltava, com o melhor critério de usabilidade.

- DRE: a linha "Fora da DRE ou sem de-para" não aparece mais (como na tela do financeiro). Vira uma nota no fim
  ("¹ Fora da DRE em abril: R$ 25 mil ›") que abre os grupos com o motivo e as categorias. Tocar numa linha abre um
  painel com o valor, o budget, a diferença, a variação, os p.p. e as categorias que formam a linha (a soma bate). Um
  ponto vermelho ou verde ao lado da linha mostra se ela está pior ou melhor que o budget.
- Orçamento: tocar numa área ou linha abre fornecedores e pedidos (realizado detalhado e pedidos de compra em aberto,
  marcados), com "Filtrar a tela por esta área". Quem vê projetos ganha "Gastos | Projetos" no topo.
- Projetos (empresas por projeto), refeito no mesmo dia a pedido do Thomaz (os números do BES1925 não batiam): sem
  budget, o acumulado de cada projeto em todos os anos que o financeiro tem. Gasto = o lançado no centro de custo do
  projeto, a base do Acompanhamento do orçamento (não a DRE); faturado = notas ligadas ao projeto. Busca por código
  ou nome; o detalhe abre por ano e o gasto por linha; o lançado sem de-para fica fora, à parte.
- Vendas: a parte "Clientes" virou "Detalhes" (clientes, marcas ou projetos, vendedores, comissões do mês, prazos,
  estados, produto e serviço). O Resumo mostra o budget do mês em cada versão (quando houve revisão) e as notas fora do
  faturado (canceladas e devoluções). O vendedor de empresa por projeto vê "Minha comissão no mês". Na Autho não há
  comissão: o financeiro não calcula comissão realizada lá, e o app não inventa regra.
- Metas: empresas sem budget de faturamento nem faturado saem da lista e viram uma nota.
- Versão nova sem fechar o app (`frontend/src/vitrine/versao.ts`): no iPhone o app da tela inicial fica aberto em
  segundo plano e mostrava a versão antiga. Ao voltar para ele depois de 30 s, confere se a página publicada aponta
  para outro pacote e recarrega (no máximo uma vez por minuto); parte carregada sob demanda que sumiu do servidor
  também recarrega em vez de quebrar.
- Repasse: mais duas leituras liberadas (`acompanhamento-orcamento/<ano>/lancamentos/`, `app/bolso/projetos/<ano>/`).

**Verificado (local)**: 37 testes no app, suíte do financeiro inteira, ruff, `tsc -b`, build e oxlint; telas
conferidas em 375 px (sem rolagem lateral), como Direção e vendedor; o vendedor recebe 403 em projetos e lançamentos.

## Entrega 1.2: folders, páginas de Multh, Inthegra e Vallenge, datasheet Festo e Omron (28/11/2026)

- Folders oficiais em PDF (SharePoint Branding/Arquivos/Folders: Grupo Teagá, B&S, Autho, Multh, Inthegra, Vallenge)
  copiados para `frontend/public/folders/` e servidos pelo próprio app. Aparecem em "Catálogos para enviar" na
  abertura e no topo da página de cada empresa, com "Abrir" e "Enviar" (no celular, o menu de compartilhar manda o
  PDF; sem ele, copia o link). `/api/vitrine/` devolve `folders`. O folder da Autho ainda cita a Piab: trocar o PDF
  quando o Marketing atualizar (mesmo nome de arquivo).
- Multh, Inthegra e Vallenge com o conteúdo inteiro dos folders: cada área abre com foto e texto, os serviços correm
  para o lado com foto e começo do texto (`resumo` na busca, só para serviço), como trabalhamos, diferenciais,
  parque de máquinas (Multh), onde atuamos (Inthegra), atuação fora do Brasil (Vallenge), manifesto e endereços.
  As fotos foram tiradas dos folders (`frontend/public/empresas/`); as da Vallenge são pequenas no PDF (cerca de
  200 px) e ficam suaves na foto grande do item: trocar por originais do Marketing quando houver.
- Datasheet Festo direto no PDF da ficha técnica em português (festo.com/br/pt/a/download-document/datasheet/<n>).
  Itens já importados mudam na próxima `importar_vitrine --autho`. Não dá para gerar o PDF com o logo da Autho: o
  servidor não consegue baixar da Festo (403).
- Omron: `importar_vitrine --fotos-omron` busca no site europeu da Omron a foto e o datasheet (PDF público) da série
  dos itens publicados, pelo código do catálogo com traço. O de-para sem traço → com traço (18.213 códigos) saiu da
  lista de preços da Omron São Paulo FY26/27 (`conteudo/omron_codigos.json`, só as duas colunas de código, nenhum
  preço; a planilha não entra no repositório). Cobre 255 dos 362 Omron publicados. A série só vale se começar o
  código. A ficha do produto mostra o "Código do catálogo Omron" e o envio ao cliente usa esse código.

## Entrega 1.1: visual novo, empresas do grupo e fotos da Festo (27/11/2026)

**Implementado**
- Visual novo da entrada, da lista e da ficha. A ficha abre no vídeo (YouTube e Vimeo; o erro 153 do YouTube vinha da
  falta de `referrerPolicy`), o código se copia com um toque e "Enviar ao cliente" fica na barra fixa.
- Página de cada empresa (`#/empresa/<id>`): capa, frase, números, sobre, serviços ou marcas e contato. O conteúdo vem
  de `backend/modules/vitrine/conteudo/grupo.json`, montado com os folders oficiais (SharePoint Branding/Folders) e os
  sites; os serviços da Multh, Inthegra e Vallenge entram como itens publicados (`importar_vitrine --grupo`, roda a
  cada início). Para mudar um texto: editar o JSON e publicar.
- Autho: as 8 marcas do site novo (Festo, Fluke, Impaqt, Lenze, Omron, Qimarox, Spirax Sarco, Wika), com logo em
  `frontend/public/marca/fabricantes/`. A Piab saiu: os itens dela ficam marcados como fora da origem na próxima
  importação da Autho. A busca por marca mostra logo, texto e linhas da marca.
- Fotos da Festo (`modules/vitrine/fotos.py`, `importar_vitrine --fotos`, roda a cada início): lista pública do
  servidor de arquivos da Festo, 32.440 dos 32.736 códigos numéricos com foto. Foto do comercial não é trocada.

**Verificado (local)**: 15 testes, ruff, build e oxlint; telas conferidas no celular simulado.

**Falta**
- Depois de publicar os dois: `python manage.py consolidar_catalogo_autho` no Shell do financeiro (primeira lista) e
  `python manage.py importar_vitrine --autho --fotos` no Shell do app (tira a Piab, traz as
  marcas novas e as fotos).
- Fotos da Omron (o Omie guarda o código sem hífens; o CDN da Omron pede o número de catálogo com hífens), Fluke (dá
  para indexar pelo mapa do site), Lenze, Spirax Sarco e Wika (sem foto por código).
- Uso das fotos e logos dos fabricantes: confirmar com cada fabricante (a Autho é distribuidora).
- Imagens da Vallenge e de parte da Autho vêm do site em homologação (e-crop.com.br): trocar quando os sites forem ao ar.
- Vallenge: números do folder (1.000+ negócios, 165+ municípios, R$ 6 bi); o site novo ainda tem dados de exemplo.

## Entrega 1: portfólio aberto (27/11/2026)

Construída primeiro dentro do financeiro e movida para este projeto no mesmo dia, por decisão do Thomaz: o app é um
projeto separado, com servidor e banco próprios, e se conecta ao financeiro só pela API dele.

**Implementado**
- `modules/vitrine`: modelo `ItemVitrine`, leitura do site da B&S (só os literais de dados, sem executar o JS do site),
  candidatos da Autho (cadastro do Omie, quatro bases, VP primeiro; "PRODUTO DESCONTINUADO" ignorado quando outra base
  tem o nome; descontinuado em todas fica fora), regra de datasheet (Festo: página do produto; Omron: busca do site;
  Lenze e Piab: sem regra), API aberta com limite de taxa e cache, admin de revisão.
- `modules/vitrine/financeiro.py`: cliente da API do financeiro para o cadastro da Autho (contrato no README).
- Página `/portfolio/` (celular primeiro), instalável, com cache do que já foi visto. A raiz leva ao portfólio.
- `Dockerfile`, `scripts/iniciar.sh` e `render.yaml` (serviço web; banco Postgres criado à parte).

**Verificado (local)**: 13 testes, ruff, `tsc -b` + build, oxlint. Na construção dentro do financeiro: B&S com 65 itens,
49 fichas e 52 vídeos; Autho com 64.006 candidatos (32.736 Festo com página, 22.697 Omron com busca, 8.513 Lenze/Piab
sem regra; 5.401 descontinuados em todas as bases excluídos).

**Falta**
- No financeiro: a rota `GET /api/app/produtos-autho/` está pronta na branch `app/rota-produtos-autho` (testada
  local de ponta a ponta); falta juntar, publicar e gerar a chave (`APP_GRUPO_CHAVE` lá, `FINANCEIRO_CHAVE_APP` aqui).
- Publicar no Render (banco + serviço) e rodar `importar_vitrine --autho` lá.
- Revisão e publicação dos produtos da Autho pelo comercial; fotos e nomes legíveis da Autho.
- Conteúdo da Multh, Inthegra e Vallenge.
- Agendar a releitura semanal da B&S (hoje relê a cada início do serviço).
