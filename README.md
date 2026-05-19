# Automated Expense Tracker

A full-stack mobile application that tracks personal expenses — manually or automatically by parsing bank/UPI SMS messages using a custom-trained AI model.

---

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Backend Setup](#backend-setup)
  - [AI Model Setup](#ai-model-setup)
  - [Frontend Setup](#frontend-setup)
- [Environment Variables](#environment-variables)
- [API Reference](#api-reference)
- [AI Model Details](#ai-model-details)
- [Database Schema](#database-schema)

---

## Overview

Automated Expense Tracker lets users log and monitor their spending through two entry modes:

1. **Manual entry** — users fill in expense details directly in the mobile app.
2. **AI-powered SMS ingestion** — raw bank or UPI SMS messages are sent to a local inference server, which classifies and extracts structured expense fields (amount, merchant, date, payment method, etc.) and stores them automatically when confidence is high enough. Low-confidence extractions are returned to the user for review before saving.

---

## Architecture

```
┌─────────────────────┐
│  Expo React Native  │  ← Mobile App (iOS / Android)
│     (Frontend)      │
└────────┬────────────┘
         │ HTTPS / REST
┌────────▼────────────┐
│  Express.js API     │  ← Backend (Node.js)
│  (Backend)          │  JWT Auth · PostgreSQL · Zod Validation
└────────┬────────────┘
         │
    ┌────┴────────────────────────┐
    │                             │
┌───▼──────────┐     ┌───────────▼────────────┐
│  PostgreSQL  │     │  FastAPI Inference      │
│  (Database)  │     │  Server (localhost:8001)│
└──────────────┘     │  ONNX DistilBERT Model  │
                     └────────────────────────┘
```

- The **Backend** is the only service exposed to the internet.
- The **FastAPI inference server** runs locally on `localhost:8001` — it is never publicly exposed.
- The **AI model** is a custom multi-task DistilBERT model trained on synthetic Indian bank/UPI SMS data and exported to ONNX for fast CPU inference.

---

## Features

- **User authentication** — register and login with JWT-based auth; tokens expire in 1 day by default.
- **Manual expense entry** — add expenses with title, amount, category, payment method, date, and notes.
- **AI SMS parsing** — send a raw SMS string; the model classifies it as financial or not and extracts structured fields.
- **Confidence-based routing** — extractions with confidence ≥ 0.85 are saved automatically; below threshold they are returned for user confirmation.
- **Analytics dashboard** — spending breakdown by category (pie/bar charts) and weekly spending trend line chart.
- **Budget tracking** — per-user monthly and daily budget with visual progress indicators.
- **Multi-currency support** — INR, USD, EUR, GBP, AED, SGD, JPY.
- **Transaction history** — filterable list of all expenses with pagination.
- **User profile management** — update name and budget targets.

---

## Tech Stack

### Frontend

| Technology             | Version | Purpose                       |
| ---------------------- | ------- | ----------------------------- |
| React Native (Expo)    | ~54.0   | Mobile framework              |
| TypeScript             | ~5.9    | Type safety                   |
| React Navigation       | ^7.0    | Screen navigation             |
| React Native Paper     | ^5.15   | Material Design UI components |
| Zustand                | ^4.4    | Global state management       |
| react-native-chart-kit | ^6.12   | Spending charts               |
| react-native-svg       | ^13.12  | SVG rendering for charts      |
| dayjs                  | ^1.11   | Date formatting               |
| Expo Secure Store      | ~15.0   | Secure token storage          |

### Backend

| Technology         | Version | Purpose                      |
| ------------------ | ------- | ---------------------------- |
| Node.js (ESM)      | —       | Runtime                      |
| Express            | ^5.2    | HTTP framework               |
| PostgreSQL         | —       | Primary database             |
| pg                 | ^8.20   | Postgres client              |
| jsonwebtoken       | ^9.0    | JWT auth tokens              |
| bcrypt             | ^6.0    | Password hashing             |
| zod                | ^4.3    | Request & schema validation  |
| helmet             | ^8.1    | HTTP security headers        |
| cors               | ^2.8    | Cross-origin requests        |
| express-rate-limit | ^7.5    | Rate limiting on SMS routes  |
| morgan             | ^1.10   | Request logging              |
| dotenv             | ^17.3   | Environment variable loading |

### AI Model

| Technology                 | Version | Purpose                           |
| -------------------------- | ------- | --------------------------------- |
| Python                     | ≥3.10   | Runtime                           |
| PyTorch                    | ≥2.2    | Model training                    |
| Transformers (HuggingFace) | ≥4.40   | DistilBERT base model & tokenizer |
| ONNX Runtime               | ≥1.18   | Production inference              |
| FastAPI                    | ≥0.111  | Inference HTTP server             |
| Uvicorn                    | ≥0.29   | ASGI server                       |
| Pydantic                   | ≥2.7    | Request/response validation       |
| seqeval                    | ≥1.2    | NER evaluation metrics            |
| scikit-learn               | ≥1.4    | Classification metrics            |

---

## Project Structure

```
Automated-Expense-Tracker/
├── AiModel/                        # AI inference service (Python)
│   ├── requirements.txt
│   ├── data/
│   │   ├── generate_synthetic.py   # Generates labeled training data (Indian bank SMS)
│   │   └── labeled/
│   │       ├── train.jsonl
│   │       └── test.jsonl
│   ├── model/
│   │   ├── sms_extractor.onnx      # Exported ONNX model
│   │   ├── label_map.json          # NER label → ID mappings
│   │   └── checkpoints/best/       # Best PyTorch checkpoint + tokenizer
│   ├── serve/
│   │   ├── api.py                  # FastAPI server (runs on localhost:8001)
│   │   └── inference.py            # ONNX inference engine
│   └── training/
│       ├── train.py                # Multi-task DistilBERT trainer
│       ├── evaluate.py             # Evaluation on test set
│       └── export_onnx.py          # Export PyTorch checkpoint → ONNX
│
├── Backend/                        # Express API (Node.js)
│   ├── package.json
│   └── src/
│       ├── app.js                  # Express app setup (middleware, routes)
│       ├── server.js               # HTTP server entry point
│       ├── config/
│       │   ├── db.js               # PostgreSQL pool
│       │   └── env.js              # Validated environment config
│       ├── controllers/
│       │   ├── auth.controller.js          # Register / Login
│       │   ├── expenseController.js        # CRUD for expenses
│       │   ├── smsIngestion.controller.js  # SMS extract + confirm pipeline
│       │   └── userInfo.controller.js      # Profile & budget
│       ├── db/
│       │   └── schema.sql          # PostgreSQL table definitions
│       ├── middleware/
│       │   ├── auth.middleware.js  # JWT bearer token verification
│       │   └── error.middleware.js # Global error handler
│       ├── routes/
│       │   ├── auth.routes.js
│       │   ├── expense.routes.js
│       │   ├── sms.routes.js
│       │   └── user.routes.js
│       ├── services/
│       │   ├── smsExtractorClient.js       # HTTP client for inference server
│       │   ├── expenseNormalizer.js        # Maps AI output → DB schema fields
│       │   └── expenseExtractionValidator.js # Zod validation before DB write
│       └── utils/
│           └── jwt.js
│
└── Frontend/                       # Expo React Native app (TypeScript)
    ├── package.json
    ├── tsconfig.json
    └── src/
        ├── app/
        │   ├── App.tsx             # Root: PaperProvider + AuthProvider + Navigator
        │   └── navigation/
        │       ├── RootNavigator.tsx   # Auth vs main stack switching
        │       ├── TabNavigator.tsx    # Bottom tab bar
        │       └── LayoutWrapper.tsx
        ├── config/
        │   └── api.ts              # Base URL config
        ├── context/
        │   └── AuthContext.tsx     # Auth state + token persistence
        ├── screens/
        │   ├── home/               # Dashboard: monthly summary + recent transactions
        │   ├── analytics/          # Spending breakdown + charts
        │   ├── addExpense/         # Manual expense entry form
        │   ├── transcations/       # Full transaction history
        │   ├── profile/            # User profile + budget settings
        │   ├── login/
        │   └── signup/
        ├── services/
        │   ├── authApi.ts
        │   └── expenseAPI.ts
        ├── store/                  # Zustand store (expense + user slices)
        ├── theme/
        │   └── GlobalTheme.ts      # React Native Paper light theme
        └── utils/
            ├── CategoryIcon.tsx
            └── dateUtils.ts
```

---

## Getting Started

### Prerequisites

- Node.js ≥18
- PostgreSQL ≥14
- Python ≥3.10
- Expo CLI (`npm install -g expo-cli`)
- A physical device or emulator (iOS/Android)

---

### Backend Setup

1. **Install dependencies**

   ```bash
   cd Backend
   npm install
   ```

2. **Create the database**

   ```sql
   CREATE DATABASE expense_tracker;
   ```

3. **Run the schema**

   ```bash
   psql -d expense_tracker -f src/db/schema.sql
   ```

4. **Configure environment** — create `Backend/.env`:

   ```env
   DATABASE_URL=postgresql://user:password@localhost:5432/expense_tracker
   JWT_SECRET=your-secret-key-here
   JWT_EXPIRES_IN=1d
   PORT=5000
   SMS_INFERENCE_URL=http://127.0.0.1:8001
   ```

5. **Start the server**
   ```bash
   npm run dev      # development (nodemon)
   npm start        # production
   ```

The API will be available at `http://localhost:5000`.

---

### AI Model Setup

1. **Install Python dependencies**

   ```bash
   cd AiModel
   pip install -r requirements.txt
   ```

2. **Generate training data** (optional — labeled data is already included)

   ```bash
   python data/generate_synthetic.py
   ```

3. **Train the model** (optional — a pre-exported ONNX model is included)

   ```bash
   python training/train.py
   ```

4. **Export to ONNX** (required after training)

   ```bash
   python training/export_onnx.py
   ```

5. **Start the inference server**

   ```bash
   uvicorn serve.api:app --host 127.0.0.1 --port 8001
   ```

   > The server must be running for SMS extraction to work. It binds only to `127.0.0.1` and should never be exposed publicly.

---

### Frontend Setup

1. **Install dependencies**

   ```bash
   cd Frontend
   npm install
   ```

2. **Configure the API base URL** in `src/config/api.ts` — set it to your machine's local IP for device testing:

   ```ts
   export const API_BASE_URL = "http://192.168.x.x:5000";
   ```

3. **Start the Expo development server**
   ```bash
   npm start          # opens Expo DevTools
   npm run android    # Android emulator
   npm run ios        # iOS simulator (macOS only)
   ```

---

## Environment Variables

| Variable            | Required | Default                 | Description                        |
| ------------------- | -------- | ----------------------- | ---------------------------------- |
| `DATABASE_URL`      | Yes      | —                       | PostgreSQL connection string       |
| `JWT_SECRET`        | Yes      | —                       | Secret key for signing JWT tokens  |
| `JWT_EXPIRES_IN`    | No       | `1d`                    | JWT token expiry duration          |
| `PORT`              | No       | `5000`                  | Backend server port                |
| `SMS_INFERENCE_URL` | No       | `http://127.0.0.1:8001` | URL of the Python inference server |

---

## API Reference

All routes except `/api/auth/*` and `/api/health` require a `Authorization: Bearer <token>` header.

### Auth

| Method | Path                 | Description                                            |
| ------ | -------------------- | ------------------------------------------------------ |
| `POST` | `/api/auth/register` | Register a new user. Body: `{ name, email, password }` |
| `POST` | `/api/auth/login`    | Login. Body: `{ email, password }`. Returns JWT token. |

### Expenses

| Method | Path                | Description                                  |
| ------ | ------------------- | -------------------------------------------- |
| `GET`  | `/api/expenses`     | List all expenses for the authenticated user |
| `POST` | `/api/expenses`     | Create a manual expense                      |
| `GET`  | `/api/expenses/:id` | Get a single expense by ID                   |

### SMS Ingestion

Rate-limited to 30 requests per minute.

| Method | Path               | Description                                                     |
| ------ | ------------------ | --------------------------------------------------------------- |
| `POST` | `/api/sms/extract` | Classify and extract a raw SMS. Body: `{ text, sender? }`       |
| `POST` | `/api/sms/confirm` | Save a reviewed low-confidence extraction as a verified expense |

**`POST /api/sms/extract` response**:

- If `confidence ≥ 0.85` → expense is saved automatically, response includes `{ saved: true, expense }`.
- If `confidence < 0.85` → response includes `{ requiresReview: true, payload }` — no DB write.
- If message is not financial → `{ isFinancial: false }` — no DB write.

### User

| Method  | Path        | Description                            |
| ------- | ----------- | -------------------------------------- |
| `GET`   | `/api/user` | Get user profile and budget settings   |
| `PATCH` | `/api/user` | Update profile or monthly/daily budget |

### Health

| Method | Path          | Description            |
| ------ | ------------- | ---------------------- |
| `GET`  | `/api/health` | Backend liveness check |

---

## AI Model Details

The model is a **multi-task DistilBERT** (`distilbert-base-uncased`) fine-tuned on synthetic Indian bank and UPI SMS messages.

### Tasks

| Task           | Type                 | Description                                   |
| -------------- | -------------------- | --------------------------------------------- |
| Classification | Binary               | Is this message financial? (`is_financial`)   |
| NER            | Token classification | Extract structured entities using BIO tagging |

### NER Entity Labels

| Label                                  | Example                   |
| -------------------------------------- | ------------------------- |
| `B-AMOUNT`, `I-AMOUNT`                 | `5,000.00`, `Rs 250`      |
| `B-CURRENCY`                           | `INR`, `USD`              |
| `B-MERCHANT`, `I-MERCHANT`             | `SWIGGY`, `HDFC BANK`     |
| `B-DATE`, `I-DATE`                     | `12-03-24`, `13 Apr 2026` |
| `B-PAYMENT_METHOD`, `I-PAYMENT_METHOD` | `UPI`, `Credit Card`      |
| `B-TRANSACTION_TYPE`                   | `debited`, `credited`     |
| `B-ACCOUNT_REF`                        | `XX1234`                  |

### Confidence Threshold

The backend uses **0.85** as the confidence threshold:

- `≥ 0.85` → auto-saved as `is_user_verified = false` (AI-sourced, not user confirmed)
- `< 0.85` → returned to the user for review; saved only on explicit `POST /api/sms/confirm`

### Inference Pipeline

1. Tokenize input (max 128 tokens) using the fine-tuned DistilBERT tokenizer.
2. Run ONNX session (CPU, `CPUExecutionProvider`).
3. Softmax over classification logits → `isFinancial`, `confidence`.
4. Decode BIO tag sequence → named entity spans.
5. Normalize entities → backend schema fields via `expenseNormalizer.js`.
6. Validate with Zod schema via `expenseExtractionValidator.js`.

### Training Data

Synthetic data is generated by `AiModel/data/generate_synthetic.py` — it produces realistic Indian bank/UPI/debit/credit card SMS templates with randomized merchants, amounts, dates, and accounts.

---

## Database Schema

### `users`

| Column           | Type          | Description             |
| ---------------- | ------------- | ----------------------- |
| `id`             | UUID (PK)     | Auto-generated          |
| `name`           | VARCHAR(100)  | Display name            |
| `email`          | VARCHAR(255)  | Unique login email      |
| `password_hash`  | TEXT          | bcrypt hash             |
| `monthly_budget` | NUMERIC(12,2) | Optional monthly budget |
| `daily_budget`   | NUMERIC(12,2) | Optional daily budget   |
| `created_at`     | TIMESTAMP     | Registration timestamp  |

### `expenses`

| Column              | Type          | Description                                                  |
| ------------------- | ------------- | ------------------------------------------------------------ |
| `id`                | UUID (PK)     | Auto-generated                                               |
| `user_id`           | UUID (FK)     | References `users.id`                                        |
| `entry_type`        | VARCHAR(50)   | `expense`, `income`, `paid_to_person`, `subscription`, `emi` |
| `source_type`       | VARCHAR(50)   | `manual`, `sms_ai`, `message_ai`                             |
| `amount`            | NUMERIC(12,2) | Transaction amount (≥ 0)                                     |
| `currency`          | VARCHAR(10)   | Default `INR`                                                |
| `title`             | VARCHAR(150)  | Short description                                            |
| `category`          | VARCHAR(100)  | Spending category                                            |
| `paid_to`           | VARCHAR(150)  | Merchant or recipient name                                   |
| `payment_for`       | VARCHAR(200)  | Purpose of payment                                           |
| `payment_method`    | VARCHAR(50)   | UPI, Card, Cash, etc.                                        |
| `payment_date`      | TIMESTAMP     | When the transaction occurred                                |
| `notes`             | TEXT          | Optional user notes                                          |
| `payment_proof_url` | TEXT          | Optional receipt image URL                                   |
| `source_text`       | TEXT          | Original SMS text (for AI-sourced records)                   |
| `ai_confidence`     | NUMERIC(5,2)  | Model confidence score (0–1)                                 |
| `ai_raw_json`       | JSONB         | Full raw extraction output from the AI model                 |
| `metadata`          | JSONB         | Additional structured metadata                               |
| `is_user_verified`  | BOOLEAN       | Whether the user has confirmed this record                   |
| `created_at`        | TIMESTAMP     | Record creation time                                         |
| `updated_at`        | TIMESTAMP     | Last update time                                             |
