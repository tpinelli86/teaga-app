# Handoff — App do Grupo Teagá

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
