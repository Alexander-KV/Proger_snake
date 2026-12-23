FROM node:24-bookworm-slim AS frontend
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM python:3.13-slim-bookworm
COPY --from=ghcr.io/astral-sh/uv:0.11.3 /uv /usr/local/bin/uv
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY backend/pyproject.toml backend/uv.lock backend/
RUN uv sync --project backend --locked --no-dev && install -d -o 65532 -g 65532 /app/data
COPY backend backend
COPY docs docs
COPY --from=frontend /build/dist dist
USER 65532:65532
CMD ["backend/.venv/bin/uvicorn", "backend.production:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
