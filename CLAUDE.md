# Instruções para o Claude Code

App do Grupo Teagá: app web instalável (PWA). Django + DRF + PostgreSQL em `backend/`, React + TypeScript (Vite) em
`frontend/`, publicado no Render por Docker (`render.yaml`). Estado e pendências em `docs/HANDOFF.md`.

- Projeto separado do financeiro (decisão de 27/11/2026). Nunca ler o banco do financeiro nem guardar chave do Omie
  aqui: o que vier do financeiro chega pela API dele, só leitura, com a chave de serviço `FINANCEIRO_CHAVE_APP`.
- Nada é gravado no Omie nem no financeiro por este app.
- Portfólio aberto (`modules/vitrine`): tudo nessa tabela pode ir para a internet. Nunca estoque, preço, custo,
  cliente ou dado financeiro na consulta aberta. Todo o cadastro da Autho é publicado (decisão de 28/11/2026); quem revisa no admin pode despublicar, e a
  reimportação respeita.
- Áreas com login (próximas entregas): login Microsoft; as permissões são as do financeiro, decididas por ele.
- Segredos nunca no navegador nem em arquivo versionado. Não versionar dados reais (planilhas, cadastros exportados).
- Interface em pt-BR, marca do Grupo Teagá (Azul Núcleo #061644, Verde Vértice #73BF02, Ubuntu). Celular primeiro.
- Antes de cada entrega: relatar o que mudou, como foi verificado e o que falta. Commit/push só com pedido do usuário.
