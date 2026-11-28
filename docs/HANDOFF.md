# Handoff — App do Grupo Teagá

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
- Folders em PDF para enviar ao cliente: o folder da Autho ainda cita a Piab.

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
