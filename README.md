# Project: Yum

Демонстрационный snapshot основного клиента карточной игры на React + Firebase. Репозиторий подготовлен для внешнего показа: исходники игры и ассеты сохранены, а рабочие секреты и служебные выгрузки убраны.

## Что входит в snapshot

- основной React-клиент игры из `src/`
- публичные игровые ассеты из `public/`
- служебные скрипты обработки изображений из `scripts/`
- конфиги сборки и деплоя (`package.json`, `firebase.json`)

## Что намеренно исключено

- реальный Telegram bot token
- production Firebase credentials внутри исходников
- Firebase service account JSON
- локальные кэши, временные профили браузера, `node_modules`, рабочая сборка `build/`

## Быстрый старт

```bash
npm install
cp .env.example .env
npm start
```

Для production-сборки:

```bash
npm run build
```

## Переменные окружения

Заполни `.env` на основе `.env.example`.

Обязательные значения для подключения к реальному backend:

- `REACT_APP_TG_BOT_TOKEN`
- `REACT_APP_TG_BOT_USERNAME`
- `REACT_APP_TG_APP_SHORT_NAME`
- `REACT_APP_FIREBASE_API_KEY`
- `REACT_APP_FIREBASE_AUTH_DOMAIN`
- `REACT_APP_FIREBASE_PROJECT_ID`
- `REACT_APP_FIREBASE_STORAGE_BUCKET`
- `REACT_APP_FIREBASE_MESSAGING_SENDER_ID`
- `REACT_APP_FIREBASE_APP_ID`
- `REACT_APP_FIREBASE_MEASUREMENT_ID`
- `REACT_APP_FIREBASE_DATABASE_URL`

Без этих значений проект можно просматривать как кодовую базу и собирать, но сетевые игровые функции не будут подключены к production-инфраструктуре.

## Назначение этого релиза

Этот snapshot подходит для:

- демонстрации структуры и визуальной части проекта
- передачи основного фронтенд-кода третьим лицам
- подготовки отдельного публичного GitHub-репозитория без утечки секретов
