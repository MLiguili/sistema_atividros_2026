#!/bin/sh
set -e

echo "[Atividros] Aplicando migrations no banco de dados..."
alembic upgrade head

if [ "$SEED_DEMO" = "true" ]; then
  echo "[Atividros] Populando admin e massa inicial de homologação (SEED_DEMO=true)..."
  python -m scripts.seed_demo
elif [ -n "$ADMIN_INITIAL_PASSWORD" ]; then
  echo "[Atividros] Verificando usuário administrador inicial..."
  python -m scripts.create_admin
fi

echo "[Atividros] Iniciando API FastAPI na porta 8000..."
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers "${UVICORN_WORKERS:-1}"
