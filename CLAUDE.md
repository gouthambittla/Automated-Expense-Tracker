# Automated Expense Tracker

Mobile expense tracker. Users enter expenses by hand, or paste a bank/UPI SMS and a local AI model pulls out the expense details.

## Agent routing

Subagents live in `.claude/agents/`. Each one is paired with a skill in `.claude/skills/<role>/` that holds that role's standards.

- `react-native-engineer`: mobile UI, building screens from screenshots, navigation, forms, analytics visuals, charts, Expo integrations.
- `backend-engineer`: Express routes, controllers, auth, SQL, validation, middleware, schema changes.
- `ai-engineer`: SMS/message extraction, structured model output, mapping AI output to the DB, confidence and review flows, evaluation.
- `product-manager`: feature scoping, PRDs, acceptance criteria, sequencing, dependencies, delivery planning.

## Conventions

- Use dependencies the project already has before adding new ones. Keep the current folder structure unless there's a concrete architectural reason to change it.
- Frontend: use theme tokens from `Frontend/src/theme/GlobalTheme.ts` and follow the layouts of existing screens.
- Backend: parameterized SQL only (`$1`, `$2`, ...), explicit validation, predictable JSON response shapes, no ORM.
- AI: validate model output before saving it, and send uncertain results to user review.
- After runnable code changes, run the smallest relevant check (see Verification).

## Services

| Dir | Stack | Run |
|---|---|---|
| `Frontend/` | Expo 54, React Native 0.81, TypeScript, React Navigation, React Native Paper, Zustand | `cd Frontend && npm start` (`npm run android` / `ios` / `web`) |
| `Backend/` | Node.js ESM, Express 5, `pg` (raw SQL), JWT, Zod, helmet, express-rate-limit | `cd Backend && npm run dev` (port 5000) |
| `AiModel/` | Python, DistilBERT multi-task model exported to ONNX, FastAPI inference server | `cd AiModel/serve && python api.py` (127.0.0.1:8001) |

Request flow: app → Express API → PostgreSQL, plus Express → FastAPI inference server for SMS.

## Key paths

- Backend wiring: `Backend/src/app.js` mounts `/api/auth`, `/api/expenses`, `/api/sms`, `/api/user`, `/api/health`. Each area has a `routes/*.routes.js` → `controllers/*` pair.
- DB schema: `Backend/src/db/schema.sql`, applied by hand with `psql -d expense_tracker -f src/db/schema.sql`. There is no migration tool.
- Env: `Backend/src/config/env.js` throws if `DATABASE_URL` or `JWT_SECRET` is missing. See `Backend/.env.example`.
- SMS pipeline: `services/smsExtractorClient.js` (the only code that calls the inference server) → `expenseExtractionValidator.js` (Zod) → `expenseNormalizer.js` → `controllers/smsIngestion.controller.js`.
- Inference: `AiModel/serve/inference.py` loads `model/sms_extractor_int8.onnx` if it exists, otherwise `sms_extractor.onnx`, plus the tokenizer from `model/checkpoints/best/`. `CONFIDENCE_THRESHOLD = 0.85`.
- Training: `AiModel/data/generate_synthetic.py` → `training/train.py` → `training/export_onnx.py`; `training/evaluate.py` measures accuracy.
- Frontend entry: `Frontend/index.js` → `src/app/App.tsx` → `src/app/navigation/` (RootNavigator, TabNavigator). The app uses React Navigation, not expo-router, even though expo-router is installed.
- Frontend API base URL: `src/config/api.ts` (`EXPO_PUBLIC_API_URL` for physical devices). API calls are in `src/services/`. Store: `src/store/useStore.ts` with slices in `src/store/slices/`.
- Theme tokens: `Frontend/src/theme/GlobalTheme.ts`. Shared UI: `src/styleComponents/`.

## Rules

- SMS confidence routing: ≥ 0.85 → save automatically; < 0.85 → return `{ requiresReview: true, payload }` and write nothing until `POST /api/sms/confirm`. Keep this behavior.
- The inference server binds to `127.0.0.1` only. Never change it to `0.0.0.0` and never expose it publicly.
- Do not log raw SMS text (`LOG_RAW_TEXT = False` in `AiModel/serve/api.py`).
- `/api/sms/*` is rate limited (30/min). All routes except `/api/auth/*` and `/api/health` need `Authorization: Bearer <token>`.
- Never commit `Backend/.env` or `Frontend/.env`. Both are gitignored.
- `AiModel/model/` holds committed binaries (ONNX + `checkpoints/best/model.pt`). Only regenerate them on purpose, and don't edit them by hand.
- The folder `Frontend/src/screens/transcations/` is misspelled. Leave the name as is unless asked to rename it, because imports depend on it.

## Verification

- Backend tests: `cd Backend && npm test` (Node's built-in `node:test`, files in `Backend/test/*.test.js`, no extra dependency).
- AiModel tests: `cd AiModel && python -m pytest` (install with `pip install -r requirements-dev.txt`; tests in `AiModel/tests/`, which can import `serve/`, `data/`, `training/` modules directly).
- Fix bugs test-first: write a failing test that reproduces the bug, then fix.
- Frontend tests: `cd Frontend && npm test` (jest-expo; tests in `__tests__/` folders next to the code).
- Frontend: `cd Frontend && npm run lint` (expo lint), plus `npx tsc --noEmit` for type checks. `tsc` currently reports one known error in `src/utils/dateUtils.ts` (`dayjs.ISO_8601` doesn't exist); treat any other error as new.
- Backend: start it with `npm run dev`, then hit `GET /api/health` and the affected endpoints.
- AI: `curl -X POST http://127.0.0.1:8001/extract -H "Content-Type: application/json" -d '{"text":"..."}'`; run `python training/evaluate.py` after changing the model.
- For backend or AI changes, say in your summary which checks were run and which were not.

## Specs

Feature specs and plans are in `docs/specs/` (e.g. SMS ingestion PRD + implementation plan). Put new specs and plans in `docs/` too.
