# Hybrid on-device SMS extraction: design

Status: approved · Date: 2026-12-07 · Supersedes the "What gets retired" section of `2026-12-03-sms-auto-capture-design.md`. The rest of that design (native listener, catch-up, local store, sync, Play policy constraints) still applies.

## Decisions (user)

- **Hybrid extraction on the phone.** The rule parser runs first. A small AI model on the device fills the formats the rules don't know. Anything still uncertain goes to user review.
- **The PC stays local.** It runs the backend and does training. It is not on the capture path.
- **Student model bundled in the APK.** It is small (about 3–10 MB, ONNX int8) and learns from the DistilBERT teacher. A new model reaches the phone with an app reinstall.
- **New goals:**
  - Add HDFC, Axis, Kotak and Paytm or other wallets.
  - The AI learns from user fixes.

## Pipeline

```
SMS (listener / catch-up / import)
  → gate: known bank sender, OR DLT-style sender + model financial prob ≥ 0.9   (non-financial dropped on phone)
  → rules parser ── verified pattern, no review reasons → AUTO (extractor: rules)
  → student model ── fills null fields, cross-checks amount
  → AUTO only if: confidence ≥ 0.85 AND amount + direction present AND known bank sender
                  AND no hard reason (card bill, self transfer, reversal) AND rules/model amounts agree
    otherwise REVIEW
  → captureStore (parsed + modelOutput + originalDraft) → sync → POST /api/expenses
  → review / dismiss / later PATCH or DELETE → sms_feedback row
PC: export_feedback.py → labeled jsonl → retrain teacher → distill student → evaluate gate → bundle in APK
```

The FastAPI server and `/api/sms/extract|confirm` stay, for three uses:
- The teacher during training.
- An evaluation tool.
- The manual-paste path.

## Feedback contract

### Table `sms_feedback`

| column | type | notes |
|---|---|---|
| id | SERIAL PK | |
| user_id | UUID NOT NULL FK users | |
| expense_id | UUID NULL FK expenses ON DELETE SET NULL | |
| source_ref | TEXT NOT NULL | dedupe key of the SMS (same as `expenses.source_ref`) |
| sender | TEXT NULL | |
| source_text | TEXT NOT NULL | transactional SMS only |
| parser_output | JSONB NULL | what the rules produced |
| model_output | JSONB NULL | what the student model produced |
| final_values | JSONB NULL | what the user ended with; NULL when dismissed or deleted |
| outcome | TEXT NOT NULL CHECK in (`confirmed_unchanged`, `edited_in_review`, `dismissed`, `edited_after_save`, `deleted_after_save`) | |
| parser_version | TEXT NULL | |
| model_version | TEXT NULL | |
| created_at | TIMESTAMPTZ DEFAULT now() | |

Two constraints:
- `UNIQUE (user_id, source_ref, outcome)`, for the review-time outcomes.
- For `edited_after_save`, a second edit of the same SMS updates the row: insert `ON CONFLICT ... DO UPDATE SET final_values, created_at`.

### `POST /api/sms/feedback`

This route needs auth and is rate-limited with the rest of `/api/sms/*`. Request body:

```json
{
  "sourceRef": "string (1..128)",
  "sender": "string | null",
  "sourceText": "string (1..2000)",
  "parserOutput": "object | null",
  "modelOutput": "object | null",
  "finalValues": "FinalValues | null",
  "outcome": "confirmed_unchanged | edited_in_review | dismissed",
  "parserVersion": "string | null",
  "modelVersion": "string | null"
}
```

`FinalValues` has these fields:

```
{ amount: number, direction: "debit"|"credit", counterparty: string|null,
  date: ISO-8601 string, entryType: string, category: string|null }
```

`finalValues` is required unless `outcome` is `dismissed`.

Responses:
- `201 { "feedback": { "id": number, "outcome": string } }` on insert.
- `200 { "feedback": null, "duplicate": true }` when the row already exists.
- `400` for validation errors, using the existing error shape.

The backend writes `edited_after_save` and `deleted_after_save` itself, inside `updateExpense` and `deleteExpense`, when the row has a `source_ref`. The client never sends those two outcomes.

## Student model

- **Splitting:** the same word splitting as the teacher (`serve/sms_tokens.word_spans`).
- **Word features:** each word gets two inputs:
  - A vocab id, with number shapes such as `<NUM>`, `<NUM.2>` and `<ACCT>`.
  - A char-CNN, so it copes with words it hasn't seen.
- **Network:** a BiLSTM (2 layers, hidden size 128).
- **Heads and labels:** the same two heads and the same 12 BIO labels as the teacher.
- **Training:** trained directly on the labeled synthetic and feedback data (hard labels).
  - Retraining the DistilBERT teacher takes about 4–11 hours on the dev laptop's CPU, so distillation from it is deferred.
  - Teacher distillation (KL divergence to soft labels) stays an optional flag, to use once a GPU or a long run is available.
  - Decision taken 2026-12-07.
- **Files:**
  - `model/student/sms_student.onnx`
  - `vocab.json`
  - `label_map.json`
  - `version.txt`
  - `parity_fixtures.json`, used by the TS port's parity test.
- **Gates:**
  - Zero unsafe rows in `evaluate_formats.py`.
  - Amount accuracy no more than 2 points below the teacher.
  - Under 50 ms per SMS on device.

## Banks

New banks: HDFC, Axis, Kotak, Paytm and Amazon Pay, added to the existing SBI and ICICI.
- New rule patterns start as *assumed* (`verified: false`).
- A real masked SMS flips a pattern to verified.
- The model can auto-save unverified formats when it is confident and the sender is a known bank.
