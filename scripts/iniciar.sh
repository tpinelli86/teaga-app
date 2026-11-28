#!/bin/sh
# Início no Render: aplica as migrações, cria o primeiro administrador (se pedido), atualiza o portfólio da B&S pelo
# site, o conteúdo das empresas (conteudo/grupo.json) e as fotos da Festo, e sobe o servidor. As leituras de fora não
# impedem o início: se a fonte estiver fora, o portfólio fica como estava.
set -e
cd /app/backend
python manage.py migrate --noinput
python manage.py criar_administrador
python manage.py importar_vitrine --grupo
python manage.py importar_vitrine --bes || echo "Aviso: não foi possível ler o site da B&S agora."
python manage.py importar_vitrine --fotos || echo "Aviso: não foi possível ler as fotos da Festo agora."
exec gunicorn config.wsgi --bind "0.0.0.0:${PORT:-10000}" --workers 2 --threads 4 --timeout 120 \
  --max-requests 500 --max-requests-jitter 50 --access-logfile -
