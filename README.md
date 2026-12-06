# App do Grupo Teagá

App web instalável (PWA) do Grupo Teagá. Projeto separado do financeiro (`teaga-financeiro`), com servidor e banco
próprios. O que vem do financeiro chega pela API dele, só leitura; este app não tem chave do Omie nem acesso ao banco
do financeiro.

## O que já existe

- **Portfólio aberto** (`/portfolio/`, sem login): B&S lida do site bes.com.br (áreas, máquinas, fichas, vídeos do
  YouTube e catálogo) e produtos da Autho (Festo, Fluke, Impaqt, Lenze, Omron, Qimarox, Spirax Sarco e Wika) com link para o datasheet do fabricante.
  Busca por código com ou sem hífens, "Enviar ao cliente", modo apresentação, instalável no celular e com o que já foi
  visto disponível sem sinal. Nada de estoque, preço, custo ou cliente.
- **Revisão** em `/admin/`: todo o cadastro da Autho entra publicado (decisão de 28/11/2026); o comercial despublica o que não
  quiser mostrar e revisa o datasheet (ação em lote,
  filtro "vendido nos últimos 12 meses"), confere o datasheet e corrige o endereço quando precisa.

Próximas entregas (com login Microsoft, dados pela API do financeiro, mesmas permissões dele): financeiro no celular,
estoque e "a chegar", comitês de S&OP e de Projetos (só a tabela do mês fechado).

## Rodar na máquina

Backend (Python 3.13 e PostgreSQL local):

```bash
cd backend
python3.13 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
cp .env.example .env   # troque o DJANGO_SECRET_KEY
.venv/bin/python manage.py migrate
.venv/bin/python manage.py createsuperuser
.venv/bin/python manage.py importar_vitrine --bes
.venv/bin/python manage.py runserver 8010
```

Frontend: `cd frontend && npm install && npm run dev` (abre em http://localhost:5174/portfolio/), ou `npm run build`
e o Django serve as telas compiladas em http://localhost:8010/portfolio/.

Testes: `cd backend && .venv/bin/python -m pytest` e `.venv/bin/ruff check .`; `cd frontend && npm run build && npm run lint`.

## Importações

```bash
python manage.py importar_vitrine --bes                                  # site da B&S (também roda a cada início no Render)
python manage.py importar_vitrine --autho                                # cadastro da Autho pela API do financeiro
python manage.py importar_vitrine --autho --arquivo-autho produtos.json  # o mesmo, de um arquivo (nunca versionar)
```

Contrato com o financeiro (`backend/modules/vitrine/financeiro.py`): `GET {FINANCEIRO_URL}/api/app/produtos-autho/` (lista consolidada pela rotina do Omie) e `GET .../produtos-autho/vendidos/`
com `Authorization: Bearer {FINANCEIRO_CHAVE_APP}`, resposta
`{"cadastros": {base: {id: {codigo, descricao, marca, familia}}}, "vendidos_12m": [código, ...]}`.
A chave `APP_GRUPO_CHAVE` do financeiro é a `FINANCEIRO_CHAVE_APP` daqui. A primeira lista sai com `python manage.py consolidar_catalogo_autho` no financeiro; depois, a rotina do Omie refaz quando o cadastro muda.

## Publicar no Render

1. **New → Postgres**: banco só do app (nome `teaga-app-db`). Copie a *Internal Database URL*.
2. **New → Blueprint**, escolha este repositório: o Render lê o `render.yaml` e cria o serviço web `teaga-app`
   (Docker). Ele pede `DATABASE_URL` (a URL do passo 1), `ADMIN_EMAIL`, `ADMIN_SENHA`, `FINANCEIRO_URL` e
   `FINANCEIRO_CHAVE_APP` (estes dois podem ficar vazios até o financeiro ter a rota).
3. Cada push na branch `main` publica de novo. A cada início, o serviço aplica as migrações e relê o site da B&S.

Segredos nunca no repositório nem no navegador.
