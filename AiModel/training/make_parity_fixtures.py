"""
Write model/student/parity_fixtures.json: text -> word spans -> ids -> predicted tags ->
extraction dict, for the TypeScript port's parity test (Frontend src/sms/model/).

Inputs are the hand-written bank-format examples in data/eval/bank_formats.jsonl plus
synthetic edge cases below. NEVER add real user SMS here: the file ships with the app repo.

Span offsets are Python code-point offsets; every fixture text is in the Basic
Multilingual Plane, so they equal JS (UTF-16) string offsets.

Usage (from AiModel/, after train_student.py):
  python training/make_parity_fixtures.py
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "serve"))

from student_features import MAX_CHARS, MAX_WORDS, word_key  # noqa: E402

FIXTURES = ROOT / "model" / "student" / "parity_fixtures.json"
EVAL_FILE = ROOT / "data" / "eval" / "bank_formats.jsonl"

# Every bank_formats row (38): all banks, debit/credit, card/UPI/wallet, and the
# non-financial notices.
SYNTHETIC = [
    ("empty text", ""),
    ("whitespace only", "  \n\t "),
    ("rupee sign, no space", "₹499.00 debited from a/c XX7788 to zomato@hdfcbank on 05-12-26 via UPI"),
    ("masked card with star", "Spent INR 1,299 on card *4321 at FLIPKART on 04/12/26."),
    ("lowercase account mask", "rs 75 debited from a/c xx909 for upi txn to 9876543210@ybl"),
    ("big Indian grouping", "Rs 12,34,567.89 credited to A/c X5566 by NEFT from GLOBEX LTD"),
    ("non-ascii letters", "Paid Rs 300 to Café Ünïcode via UPI. Ref 123456"),
    ("mixed case vpa with dots", "Sent Rs.45 to John.Doe-1@OKAXIS from A/c XX1111"),
    ("long promo past 96 words", " ".join(["Offer"] * 60 + ["Rs", "500", "debited"] + ["now"] * 50)),
    ("word longer than 16 chars", "Rs 10 debited to SUPERCALIFRAGILISTICEXPIALIDOCIOUS via UPI"),
    ("otp with amount", "OTP 482910 for txn of Rs 2,000 at AMAZON. Do not share. -HDFC"),
    ("punctuation soup", "A/c:XX9999; Amt:INR 1.00; Txn:debit; Ref#77/88-99"),
]


def cases():
    with open(EVAL_FILE, encoding="utf-8") as f:
        rows = [json.loads(line) for line in f if line.strip()]
    out = [(f"bank_formats: {r['name']}", r["text"]) for r in rows]
    out += [(f"synthetic: {name}", text) for name, text in SYNTHETIC]
    return out


def build_fixtures(engine=None):
    if engine is None:
        from student_inference import StudentEngine
        engine = StudentEngine()

    fixtures = []
    for name, text in cases():
        enc, cls_probs, word_probs = engine.run(text)
        result = engine.extract(text)
        result.pop("inferenceMs")
        tags = [engine.id2label[int(t)] for t in word_probs.argmax(-1)] if len(enc["spans"]) else []
        fixtures.append({
            "name": name,
            "text": text,
            "spans": [[w, s, e] for w, s, e in enc["spans"]],
            "word_keys": [word_key(w) for w, _, _ in enc["spans"][:MAX_WORDS]],
            "word_ids": enc["word_ids"],
            "char_ids": enc["char_ids"],
            "mask": enc["mask"],
            "cls_probs": [round(float(p), 6) for p in cls_probs],
            "tags": tags,
            "extract": result,
        })
    return {
        "model_version": engine.version,
        "max_words": MAX_WORDS,
        "max_chars": MAX_CHARS,
        "notes": "tags cover every span (words past max_words are 'O'). Compare ids and tags exactly; "
                 "cls_probs and extract.confidence within 1e-3 (int8/fp32 kernels differ across runtimes).",
        "cases": fixtures,
    }


def main():
    data = build_fixtures()
    with open(FIXTURES, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"Wrote {len(data['cases'])} cases to {FIXTURES.relative_to(ROOT)} (model {data['model_version']})")


if __name__ == "__main__":
    main()
