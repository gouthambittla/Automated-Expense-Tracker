"""
Field-level evaluation of the exported ONNX model on bank-format SMS
(data/eval/bank_formats.jsonl), run end to end through serve/inference.py.

Token-level F1 (evaluate.py) can look fine while the fields the app needs are wrong,
so this reports what matters downstream: is the amount right, and would a wrong
result have been saved without review (confidence >= threshold)?

Usage:
  python training/evaluate_formats.py                    # teacher (DistilBERT), after export_onnx.py
  python training/evaluate_formats.py --engine student   # on-device student, after train_student.py
"""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "serve"))

from extract_result import CONFIDENCE_THRESHOLD  # noqa: E402

EVAL_FILE = ROOT / "data" / "eval" / "bank_formats.jsonl"


def load_rows(path=EVAL_FILE):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def _same(a, b):
    return (a or "").strip().lower() == (b or "").strip().lower()


def evaluate(engine, rows):
    """Per-row results plus totals. A row is 'unsafe' when it would be auto-saved but is wrong."""
    results = []
    for row in rows:
        r = engine.extract(row["text"])
        auto = r["isFinancial"] and r["confidence"] >= CONFIDENCE_THRESHOLD
        cls_ok = r["isFinancial"] == row["is_financial"]
        amount_ok = (not row["is_financial"]) or (r["amount"] is not None and abs(r["amount"] - row["amount"]) < 0.005)
        merchant_ok = "merchant" not in row or _same(r["merchant"], row["merchant"])
        type_ok = "transactionType" not in row or _same(r["transactionType"], row["transactionType"])
        results.append({
            "name": row["name"],
            "cls_ok": cls_ok,
            "amount_ok": amount_ok,
            "merchant_ok": merchant_ok,
            "type_ok": type_ok,
            "auto_saved": auto,
            "unsafe": auto and not (cls_ok and amount_ok),
            "confidence": r["confidence"],
            "got": {k: r[k] for k in ("isFinancial", "amount", "merchant", "transactionType")},
        })

    financial = [x for x, row in zip(results, rows) if row["is_financial"]]
    with_merchant = [x for x, row in zip(results, rows) if "merchant" in row]
    totals = {
        "rows": len(rows),
        "classification_acc": sum(x["cls_ok"] for x in results) / len(results),
        "amount_acc": sum(x["amount_ok"] for x in financial) / max(1, len(financial)),
        "merchant_acc": sum(x["merchant_ok"] for x in with_merchant) / max(1, len(with_merchant)),
        "type_acc": sum(x["type_ok"] for x in financial) / max(1, len(financial)),
        "auto_save_rate": sum(x["auto_saved"] for x in financial) / max(1, len(financial)),
        "unsafe": sum(x["unsafe"] for x in results),
    }
    return results, totals


def load_engine(name):
    """Imported lazily: the student must not need transformers, the teacher not the student files."""
    if name == "student":
        from student_inference import get_student_engine
        return get_student_engine()
    from inference import get_engine
    return get_engine()


def main(argv=None):
    parser = argparse.ArgumentParser(description="Field-level evaluation on bank-format SMS.")
    parser.add_argument("--engine", choices=["teacher", "student"], default="teacher")
    args = parser.parse_args(argv)
    print(f"engine: {args.engine}")
    results, totals = evaluate(load_engine(args.engine), load_rows())
    for x in results:
        flags = "".join("." if ok else "x" for ok in (x["cls_ok"], x["amount_ok"], x["merchant_ok"], x["type_ok"]))
        mark = "UNSAFE " if x["unsafe"] else ("auto   " if x["auto_saved"] else "review ")
        print(f"{flags} {mark} conf={x['confidence']:.2f}  {x['name']}  -> {x['got']}")
    print()
    print("cls/amount/merchant/type flags: '.' ok, 'x' wrong")
    for k, v in totals.items():
        print(f"{k:>20}: {v:.2%}" if isinstance(v, float) else f"{k:>20}: {v}")
    if totals["unsafe"]:
        print("\nFAIL: some wrong results would be saved without review.")
        sys.exit(1)


if __name__ == "__main__":
    main()
