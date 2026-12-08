# Model evaluation log

Append one entry per trained or shipped model. Gate for every entry: `python training/evaluate_formats.py [--engine ...]`
exits 0, meaning zero **unsafe** rows (a wrong class or amount that would be auto-saved at confidence ≥ 0.85).
The figures are measured on `AiModel/data/eval/bank_formats.jsonl` (38 hand-written bank-format rows, no real user SMS).

---

## 2026-12-07 · student-2026-12-07-1 (on-device student, phase C)

**Model**
- Word embedding 64 + char-CNN (char emb 24, 64 filters, width 3, max-pool), then a 2-layer BiLSTM (hidden 128), then two heads:
  - cls: masked mean-pool → 2.
  - ner: → 12 BIO labels, in the same order as the teacher's `model/label_map.json`.
- 692,646 parameters.
- Trained on hard labels only, with no teacher distillation (decision 2026-12-07).
- Loss: 0.4·cls + 0.6·ner.
- Optimizer: AdamW with OneCycle, lr 3e-3, batch 32.
- Word dropout 0.1, dropout 0.3, seed 13.

**Data**
- `data/labeled/train.jsonl`: 4,547 rows, with no `feedback.jsonl` present.
- Vocab: 353 word keys (min freq 2, synthetic train words only) and 97 chars.

**Training time**
- 873 s for 8 epochs on the dev laptop CPU, with 2 torch threads and the machine busy with other apps.
- About 110 s per epoch.
- A 2-epoch smoke run already reached test NER F1 0.994 in 339 s.
- 6 threads ran slower than 2 on this small LSTM.

**Held-out synthetic (`test.jsonl`, 803 rows)**
- cls accuracy 1.0000.
- Entity F1 (seqeval) 0.9996.

**Export: `model/student/sms_student.onnx`**
- fp32, 2.65 MB. The 10 MB target is met.
- ONNX vs PyTorch max logit difference: 8.6e-6.
- Uses standard ONNX ops only, including `LSTM`.

**int8 (dynamic quantization)**
- It worked:
  - 0.69 MB.
  - Max logit drift 0.23.
  - Same 38/38 accuracy.
- It was **not shipped**, for two reasons:
  - It needs the contrib op `com.microsoft::DynamicQuantizeLSTM`, which may not exist in the onnxruntime-react-native build.
  - It ran slower on desktop CPU (median 4.4 ms vs 2.7 ms).
- The build is kept in `model/student/build/` (gitignored).

**Desktop latency (onnxruntime, 1 thread, the 38 rows)**
- fp32: median 2.7 ms, p95 4.3 ms.
- int8: median 4.4 ms.
- Not yet measured on a phone. The target is under 50 ms.

**bank_formats.jsonl (38 rows)**

| engine | classification | amount | merchant | type | auto-save (financial rows) | unsafe | exit |
|---|---|---|---|---|---|---|---|
| student-2026-12-07-1 (fp32) | 100.00% | 100.00% | 100.00% | 100.00% | 100.00% (28/28) | 0 | 0 |
| student int8 candidate | 100.00% | 100.00% | 100.00% | 100.00% | 100.00% | 0 | — |
| teacher on disk (April 1-epoch debug DistilBERT, not yet retrained in phase B) | 81.58% | 42.86% | 29.17% | 0.00% | 0.00% | 0 | 0 |

Gate result:
- Zero unsafe rows: **pass**.
- Amount accuracy within 2 points of the teacher: passes trivially, because the teacher on disk is the stale debug model. Re-check after the phase B retrain.

**Caveats**
- The eval rows and the synthetic training templates cover the same bank formats, so 100% here is optimistic.
- The student is very confident on known formats (confidence 0.99–1.00), which is typical of synthetic-only training.
- An out-of-template probe used 15 invented texts (other banks, recharge, refunds, failed UPI, mandate reminders). It is not committed and not a gate:
  - 8 were auto-saved, and all 8 had the right class and amount.
  - 1 arguable case: a telecom recharge receipt ("Your Rs 200 recharge ... is successful") was auto-saved as financial. On the phone, auto-save also requires a known bank sender, so it would go to review.
  - A Federal-style "Txn of INR 742.00 done" was auto-saved at 0.85 with transaction type "done" (amount correct). The phone's `decide()` must still require a debit/credit direction (phase D).
- Empty or whitespace-only text never runs the model and returns non-financial. This is spec rule 6 in `serve/student_features.py`.
