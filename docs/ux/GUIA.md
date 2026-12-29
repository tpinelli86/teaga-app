# Guia visual do App Teagá (18/12/2026)

O mesmo padrão do Vendas da Autho (`tpinelli86/vendas`, `docs/ux/GUIA.md`, PRs #30 e #31), para os três sistemas
(App Teagá, Vendas e Financeiro) terem a mesma cara. O objetivo não é "letra maior": cada tela responde rápido à
pergunta de quem a usa, com hierarquia clara, dados no gráfico certo e nada sobrando.

## Antes de desenhar uma tela
1. Quem usa (Direção, gestor, vendedor 50+, técnico) e onde (celular na rua, computador no escritório).
2. A primeira pergunta da tela ("quanto faturei e quanto falta?", "o que chega esta semana?"). Ela vai no topo,
   grande (um número herói por tela, no máximo). O resto desce em ordem de uso.
3. O que é número (cartão), o que é comparação no tempo (gráfico de colunas), o que é ranking (linhas com barra), o
   que é lista para agir (linhas clicáveis), o que é explicação (uma linha cinza ou recolhida; parágrafo no meio da
   tela, nunca).
4. Estados: carregando, vazio (com o que fazer), erro, sem permissão.

## Navegação
- Celular: topo azul com a marca e o nome da tela; barra azul embaixo com as abas (ativa em branco, ícone verde).
- Computador (≥ 961 px, com login): menu lateral azul compacto com a marca no alto; topo branco com o título da tela
  em 1,4 rem; conteúdo até 1240 px. Tudo em `tema.css`, sem mudar `Comum.tsx` (as abas são as mesmas).
- Os controles da tela (troca Vendas | Metas, empresa, mês, partes) ficam numa faixa só no computador, do tamanho do
  texto e à esquerda; no celular podem quebrar em linhas, mas sem empilhar quatro níveis de navegação.

## Tipografia (Ubuntu)
- Letra-base 15 px no computador e 16 px no celular (`:root` em `tema.css`). Não aumente por tela.
- Título de bloco 1,08 rem/500; rótulo 0,8 rem cor `--suave`; número de cartão 1,6 rem/700; herói 2,2 rem/700.
- Sem caixa alta nem letter-spacing em rótulos e títulos de seção. Números com `tabular-nums`.
- Ubuntu não tem 600: use 400, 500 e 700.

## Cores (marca Teagá)
- Azul Núcleo `#061644`: texto, títulos, menu, botão principal. Verde Vértice `#73BF02`: só forma (traço de meta,
  marcador, aba ativa, ▲). **Nunca texto verde sobre branco** (nem o verde escuro): "bom" é texto azul com ▲ verde.
- Neutros: `--suave #515c7c`, `--borda #e1e3e9`, `--borda-forte #cdd0da`, `--linha-suave #f6f7f9`, `--fundo #f3f4f7`.
- Estados: erro `--erro #b42318` / `--erro-fundo`; alerta `--alerta-texto #7a5a00` / `--alerta-claro`; informação
  `--info-fundo #e8ecf8`. Estado sempre com palavra ou ícone, nunca só cor.
- Gráficos (os do Vendas, validados para daltonismo): realizado `--c-real #2E5BDB`, meta/orçamento `--c-meta
  #73BF02` (traço), previsão `--c-prev #8B5CF6` (ponto), trilho `--c-trilho #e8ecf8`.

## Componentes (use estes antes de criar outros)
- `Kpi` (Comum.tsx): rótulo, número, `medidor` opcional (barra fina + traço verde da meta) e nota; `heroi` para o
  número da tela (cartão azul, ocupa 2 colunas no computador). `.b-kpis` faz a grade (2 no celular, 4 no computador).
- `Bloco` (Comum.tsx): cartão branco com `h2`, uma linha de explicação e ações à direita.
- `GraficoColunas` (Graficos.tsx): colunas por mês ou dia, uma escala, eixo com números redondos, meta como traço,
  previsão como ponto, coluna em vermelho com a palavra na dica quando passou do limite, dica ao passar o mouse,
  "Ver como tabela". `Medidor` e `Segmentos` para barras de uma linha.
- `Lista` (Comum.tsx): ranking em linhas compactas nome · barra · valor · %.
- `.b-duas`: duas colunas no computador, uma no celular. `.b-tabela`: tabela compacta com cabeçalho em frase normal.

## Gráficos
- Uma escala só (nunca dois eixos). Barras de até 24 px com ponta de 4 px. Grade de 1 px clara.
- Legenda com 2+ séries; rótulo escrito só no ponto que importa (o mês aberto, o último).
- Comparação com meta: barra (realizado) + traço verde (meta), não duas barras lado a lado.
- Composição (carteira em dia / vencida): uma barra segmentada, não pizza.
- Ranking: linhas com barra, ordenadas, com o valor à direita.

## Celular (≤ 760 px)
- Margem de 16 px; nada de rolagem lateral; alvos de 44 px.
- Tabela de 4+ colunas: veja se cabe; se não, desenhe linhas (nome em cima, números embaixo).

## Onde fica o estilo
- `tema.css`: tokens e peças comuns (vem depois de `vitrine.css` e `bolso.css`).
- `bolso/graficos.css`: gráficos comuns. Cada tela tem o próprio CSS importado no componente (`dre.css`,
  `vendas.css`, `estoque.css`…).
- Só apresentação: nenhuma regra de negócio, permissão, leitura ou filtro muda no redesenho.
