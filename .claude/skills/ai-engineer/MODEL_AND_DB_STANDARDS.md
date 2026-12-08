# Model And DB Standards

## Model Integration Standards

1. Version the model and the label map. Record the version in `metadata.modelVersion` (currently `distilbert-sms-v2`).
2. Keep `model/label_map.json`, the trained checkpoint and the exported ONNX file in sync. Never ship an ONNX export from a different training run than the label map.
3. Log request and response metadata (timing, confidence) without logging raw SMS text.
4. Keep model access behind `smsExtractorClient.js`, the narrow adapter, so the model can be swapped.
5. Handle inference failures with timeouts and a clean fallback. When the server is down the API returns `503`, and it must never save a partial record.

## Database Mapping Standards

- Persist original text in `source_text`.
- Persist confidence in `ai_confidence`.
- Persist raw structured model output in `ai_raw_json`.
- Persist pipeline metadata such as model name, provider, prompt version, parser version, sender type, and ingestion source in `metadata`.
- Set `source_type` to a clear AI-backed source value such as `sms_ai` or `message_ai`.
- Set `is_user_verified` to `false` by default unless a human confirms the record.

## Engineering Standards

- Do not couple model-specific parsing to route handlers. Entity-to-field mapping belongs in `expenseNormalizer.js`.
- Keep extraction schemas in code (`expenseExtractionValidator.js`), reviewed like any other contract.
- Add fixture-based tests for representative SMS patterns before relying on the feature.
- Track false positives and false negatives as product metrics, not just engineering notes.
- Prefer conservative automation in finance flows. It is better to ask the user to confirm than to save an incorrect transaction silently.
