# Snake Arena

Snake Arena — учебное веб-приложение для соревнований алгоритмов, управляющих змейками на общем поле.

## Основные возможности

- Блочный редактор, редактор Python и загрузка нейросетей в формате `.snakeai`.
- ИИ-помощник GigaChat рядом с Python-редактором.
- Одиночные тренировки с ботами и сохранение версий алгоритмов.
- Редактор карт, многораундовые матчи и чемпионаты.
- Прямые трансляции, результаты и повторы раундов.

## Стек

- **Интерфейс** — React, TypeScript, Vite, Tailwind CSS.
- **Сервер** — Python, FastAPI, SQLModel, SQLite.
- **Выполнение алгоритмов** — изолированный Docker-контейнер.

## Запуск

**Windows.** Запустите Docker Desktop в режиме Linux-контейнеров, затем откройте [SnakeArena.exe](SnakeArena.exe). Лаунчер установит зависимости и откроет игру в браузере.

### Ручной запуск

Понадобятся Node.js 24 с npm, Python 3.11+, uv и запущенный Docker.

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

Если выбрать раздел игры до авторизации, после входа приложение откроет
этот раздел. Для тренировки используйте аккаунт команды.

## Подключение ИИ-помощника

Откройте настройки проекта по [инструкции GigaChat API](https://developers.sber.ru/docs/ru/gigachat/quickstart/ind-using-api)
и сохраните **Authorization Key**. FastAPI получает и обновляет краткосрочный
токен доступа автоматически.

1. Скопируйте `.env.gigachat.example` в `.env.gigachat.local` в корне проекта.
2. Запишите ключ в `GIGACHAT_AUTH_KEY` и перезапустите сервер или лаунчер.
3. Войдите как команда и откройте «Тренировка» или Python-редактор
   в подготовке к матчу. Кнопка «ИИ-помощник» открывает чат.

`GIGACHAT_SCOPE` задаёт версию API, по умолчанию `GIGACHAT_API_PERS`.
`GIGACHAT_MODEL` задаёт модель, по умолчанию `GigaChat-3-Ultra`. Выберите
модель, к которой у проекта есть доступ. При ошибке проверки сертификата
укажите путь к официальному PEM в `GIGACHAT_CA_FILE`. Путь относительно
корня проекта тоже поддерживается. [Справка по сертификатам GigaChat](https://developers.sber.ru/docs/ru/gigachat/certificates).

FastAPI читает этот файл отдельно от `.env.local` исполнителя и допускает
переопределение настроек через своё окружение. Ключ остаётся на сервере.
В GigaChat уходят сообщения, отправленные игроком, и краткий игровой
контракт. Черновик из редактора автоматически не прикладывается.
Если ключ отсутствует, приложение запускается, а чат сообщает, что
подключение ещё не настроено.
