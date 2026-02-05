# AI Spec-Driven Demo (NestJS + Prisma + Postgres)

Демо‑проект, показывающий spec‑driven подход в бэкенде с жёсткими quality gates, спецификацией trade‑фичи и CI.

## Быстрые ссылки
- `docs/specs/mmorpg-trade-v1/spec.md`
- `docs/adr/0000-template.md`
- `docs/checklists/security-audit-trade-v1.md`
- `agents.md`
- `CLAUDE.md`
- `.cursorrules`
- `.github/workflows/ci.yml`

## Что внутри
- Шаблоны spec‑driven и полная спецификация trade‑фичи
- NestJS API с Prisma + Postgres
- Health endpoint, trade endpoints, idempotent finalize
- Интеграционные тесты с 1:1 соответствием AC
- CI с Postgres сервисом (lint + typecheck + tests)

## Диаграмма процесса
```mermaid
flowchart TD
  A[Идея / Требование] --> B[Spec или ADR]
  B --> C[Ревью и одобрение]
  C --> D[Имплементация]
  D --> E[Тесты и линт]
  E --> F[CI‑гейты]
  F --> G[Релиз / Выкатка]
```

## Как оценивать
1) Прочитайте спецификацию и чеклист
   - Начните с `docs/specs/mmorpg-trade-v1/spec.md`
   - Просмотрите `docs/checklists/security-audit-trade-v1.md`
2) Сверьте реализацию со спецификацией
   - Trade‑эндпоинты в `src/trade/`
   - Статусы, валидация, идемпотентность, транзакции
3) Посмотрите тестовое покрытие
   - AC‑маппинг: `tests/trade.ac.integration.spec.ts`
4) Проверьте CI и quality gates
   - `npm run lint`, `npm run typecheck`, `npm test`
   - CI в `.github/workflows/ci.yml`

## Локальный запуск
```bash
npm install
npx prisma migrate dev --name trade_v1
npm run start:dev
```

## Примечания
- Конфиг БД в `.env` и `docker-compose.yml`.
- Заголовок `x-player-id` — временная замена для аутентифицированной идентичности.