# Snake Arena

Учебное веб-приложение для соревнований алгоритмов, управляющих змейками.

- Организатор выбирает карту, настраивает раунды и запускает матч или чемпионат.
- Команды собирают стратегию из блоков, пишут Python-код или загружают нейросеть.
  В блоках можно сравнивать ходы по баллам и проверить стратегию на тестовой карте.
- Зрители следят за матчем в прямом эфире и смотрят результаты и повторы раундов. Для проектора есть полноэкранная трансляция.

Интерфейс работает на React, TypeScript и Vite. Сервер использует FastAPI и SQLite.
Алгоритмы выполняются в отдельном Docker-контейнере.

На главном экране играет фоновая музыка, а при наведении на пункты меню
слышен короткий звук. Значок динамика в шапке открывает настройки громкости.
При переходе в раздел и обратно экран плавно затемняется, а громкость
музыки меняется за секунду. Если браузер не запускает музыку сразу, щёлкните
по странице.

В редакторе матча нажмите «Сгенерировать карту», чтобы получить первую
раскладку. Для повторной генерации используйте кнопку с круговой стрелкой.

## Локальный запуск

Понадобятся Node.js 24 с npm, Python 3.11+, uv и запущенный Docker.

### Windows

Запустите [SnakeArena.exe](./SnakeArena.exe) из папки проекта. Лаунчер установит
зависимости и откроет игру в браузере. Docker Desktop должен работать в режиме
Linux-контейнеров.

### Ручной запуск

1. В корне проекта скопируйте шаблон окружения и сгенерируйте токен.

   ```bash
   cp -n .env.local.example .env.local
   python3 -c 'import secrets; print(secrets.token_urlsafe(32))'
   ```

   Запишите токен в `SNAKE_RUNNER_TOKEN` в файле `.env.local`. Храните этот файл вне Git.

2. Соберите и запустите контейнер исполнителя.

   ```bash
   docker build -t snake-arena-runner backend/training &&
   docker run --rm -d --name snake-arena-runner --read-only --init \
     --cap-drop ALL --security-opt no-new-privileges --memory 512m --pids-limit 32 \
     --cpus 4 -p 127.0.0.1:8765:8765 --env-file .env.local snake-arena-runner
   ```

3. Запустите сервер в первом терминале.

   ```bash
   uv sync --project backend --locked
   uv run --project backend --locked uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000 --no-proxy-headers
   ```

4. Запустите интерфейс во втором терминале и откройте [localhost:5173](http://localhost:5173).

   ```bash
   npm ci
   npm run dev
   ```

Для остановки контейнера выполните `docker stop snake-arena-runner`.

## Проверки

```bash
npm run lint
npm run build
npm run format:check
uv run --project backend --locked python -m pytest backend/tests
uv run --project backend --locked ruff format --check backend
```

## Документация

- [Возможности проекта и запуск матча по локальной сети](docs/current-state.md)
- [Правила подготовки алгоритмов и онлайн-матчей](docs/superpowers/specs/2026-11-19-algorithm-matches-design.md)
- [Формат нейросетей .snakeai](docs/contracts/neural-model.md)
- [Руководство по нейросетям (Word)](src/assets/snake-arena-neural-guide.docx)
- [Архитектура](docs/architecture.md)
- [Дизайн интерфейса](docs/design.md)
- [Руководство по разработке](docs/development.md)
