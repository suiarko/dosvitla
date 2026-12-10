# ДоСвітла CDN API (Cloudflare Worker)

Легкий edge-кеш нормалізованих графіків відключень по 7 регіонах України (`kyiv`, `kyiv-region`, `dnipro-dtek`, `dnipro-cek`, `odesa`, `lviv`, `ivano-frankivsk`) для Chrome-розширення та Desktop-віджета.

## Ендпоінти
- `GET /v1/health` — стан сервісу та список підтримуваних регіонів.
- `GET /v1/schedule/:region.json` — нормалізований JSON графіка по всіх чергах регіону (кешується в Cloudflare KV + Edge Cache, оновлюється Cron кожні 5 хв).
- `GET /v1/lookup/yasno?region=kyiv|dnipro-dtek|dnipro-cek&city=...&street=...&house=...` — разовий пошук черги за адресою через офіційний YASNO v2 API.

## Локальний запуск
```bash
cd worker
wrangler dev
```

## Деплой у Cloudflare (безкоштовний тариф)
1. Авторизуйтесь у Cloudflare:
   ```bash
   wrangler login
   ```
2. Створіть KV namespace (рекомендовано для Cron-кешу):
   ```bash
   cd worker
   wrangler kv namespace create SCHEDULES_KV
   ```
   Вставте отриманий `id` у `worker/wrangler.toml` (розкоментуйте блок `[[kv_namespaces]]`).
3. Задеплойте Worker:
   ```bash
   wrangler deploy
   ```
4. (Опціонально) Прив’яжіть власний домен, наприклад `api.dosvitla.app`, у Cloudflare Dashboard → Workers → Triggers → Custom Domains.
