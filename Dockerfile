# App do Grupo Teagá (Render): Django em contêiner servindo a API e as telas numa porta só.
# Etapa 1: compila as telas (React/Vite).
FROM node:22-slim AS telas
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# Etapa 2: Django.
FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    DJANGO_DEBUG=false \
    DJANGO_HTTPS=true
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ backend/
COPY --from=telas /app/frontend/dist frontend/dist
COPY scripts/iniciar.sh scripts/iniciar.sh
WORKDIR /app/backend
RUN DJANGO_SECRET_KEY=montagem python manage.py collectstatic --noinput -v0
CMD ["sh", "/app/scripts/iniciar.sh"]
