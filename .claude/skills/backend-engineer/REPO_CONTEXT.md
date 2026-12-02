# Backend Repo Context

Use this file as the repo-specific grounding for backend work.

Current stack detected from `Backend/package.json`:

- Express `^5.2.1`
- PostgreSQL client `pg` `^8.20.0`
- `zod` `^4.3.6`
- `jsonwebtoken`, `bcrypt`, `helmet`, `cors`, `morgan`, `express-rate-limit`
- `nodemon` for local development

Observed repo patterns:

- App bootstrapping lives in `src/app.js` (mounts `/api/auth`, `/api/expenses`, `/api/sms`, `/api/user`, `/api/health`) and `src/server.js`.
- `src/config/env.js` loads env and throws if `DATABASE_URL` or `JWT_SECRET` is missing. The database pool is in `src/config/db.js`.
- `auth.controller.js`, `expenseController.js` and `userInfo.controller.js` still contain manual validation and SQL directly.
- The SMS flow uses a service layer in `src/services/`: `smsExtractorClient.js` (calls the inference server), `expenseNormalizer.js` and `expenseExtractionValidator.js` (Zod). Follow this pattern for new non-trivial flows.
- `/api/sms/*` is rate limited to 30 requests/min in `routes/sms.routes.js`.
- `src/db/schema.sql` defines `users` (including `monthly_budget`, `daily_budget`) and `expenses` (including the AI fields). It is applied by hand with `psql`, and there is no migration tool.
- `src/middleware/error.middleware.js` is a stub that turns every error into a `500`.
- No transactions are used yet. No tests exist (`npm test` is a placeholder).

Practical implications:

- Next improvements: move the manual validation in the older controllers to Zod, map errors properly (400/401/404/409 instead of 500 for everything), and add tests (e.g. Vitest or Jest + supertest).
- Schema changes need an idempotent SQL snippet (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS`) because there are no migrations.
- Stay aligned with ESM imports and the current route/controller structure.
