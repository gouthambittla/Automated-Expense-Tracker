"""
Export user feedback (the sms_feedback table) as labeled training and eval data.

Each feedback row holds the SMS text and the values the user ended with
(final_values: amount, direction, counterparty, date, ...). This script finds those
values in the text and turns the row into word-level BIO tags with
sms_tokens.label_entities, the same schema as data/labeled/*.jsonl:

  confirmed_unchanged / edited_in_review / edited_after_save -> financial example
  dismissed                                                   -> non-financial negative, all tags O
  deleted_after_save                                          -> skipped (a delete may mean "duplicate", not "not an expense")

Only the latest outcome per (user_id, source_ref) is used. A row whose amount, or whose
non-null counterparty, can't be placed on word boundaries is skipped and counted: a
guessed label is worse than no label. Secondary fields (currency, account, date,
payment method) are tagged when found with the same conventions as the synthetic
generator, and left out otherwise.

Rows are split by a hash of source_ref: ~80% -> data/labeled/feedback.jsonl (training),
~20% -> data/eval/real_feedback.jsonl (held out, evaluate_formats.py schema).

Privacy: the output files contain real SMS and are gitignored. This script prints
counts only, never SMS text or field values.

Usage (DATABASE_URL as in Backend/.env):
  python data/export_feedback.py
"""

import argparse
import hashlib
import json
import os
import re
import sys
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "serve"))
from sms_tokens import label_entities, normalize_amount, word_spans  # noqa: E402

TRAIN_OUT = ROOT / "data" / "labeled" / "feedback.jsonl"
EVAL_OUT = ROOT / "data" / "eval" / "real_feedback.jsonl"

FINANCIAL_OUTCOMES = {"confirmed_unchanged", "edited_in_review", "edited_after_save"}
EVAL_SHARE_PERCENT = 20
IST = timezone(timedelta(hours=5, minutes=30))

_NUMBER_WORD = re.compile(r"\d+(?:,\d+)*(?:\.\d+)?")
_CURRENCY_WORDS = {"rs", "inr", "₹"}
_SKIP_BEFORE_AMOUNT = {".", ":"}           # 'Rs.250', 'INR:250'

# Words that carry the direction, strongest first. Bare 'debit'/'credit' are left out on
# purpose: they mostly appear in 'Debit Card' / 'Credit Card'.
_TYPE_WORDS = {
    "debit": [
        ["debited", "spent", "paid", "sent", "withdrawn", "transferred", "deducted"],
        ["payment", "purchase", "recharge"],
    ],
    "credit": [
        ["credited", "received", "deposited", "refunded"],
        ["refund"],
    ],
}

_METHODS = ["Credit Card", "Debit Card", "Card", "ATM", "BBPS", "NEFT", "IMPS", "RTGS", "UPI", "Paytm"]
_ACCOUNT_WORD = re.compile(r"^[Xx]+\d{3,6}$")          # X1234, XX234, XXXXXXXX1234
_ACCOUNT_DIGITS = re.compile(r"^\d{3,6}$")             # '**5678', 'ending 4321'

_DATE_PATTERNS = [
    # 03Dec25, 02-Dec-25, 1 Dec 2025
    (re.compile(r"(?<![A-Za-z0-9])(\d{1,2})([-/ ]?)([A-Za-z]{3})\2(\d{4}|\d{2})(?![A-Za-z0-9])"), "dmy_alpha"),
    # 02/12/25, 03-12-2025
    (re.compile(r"(?<![A-Za-z0-9])(\d{1,2})([-/])(\d{1,2})\2(\d{4}|\d{2})(?![A-Za-z0-9])"), "dmy"),
    # 2025-12-03
    (re.compile(r"(?<![A-Za-z0-9])(\d{4})-(\d{2})-(\d{2})(?![A-Za-z0-9])"), "iso"),
]
_MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], start=1)}


# ── finders: each returns (surface as written in the text, start offset) or None ─

def find_amount(text, amount):
    """
    The number word equal to `amount` ('1,234.50', '1234.5', '250.0'). A number right
    after Rs/INR/₹ wins; without one, the value must occur exactly once.
    """
    try:
        target = float(amount)
    except (TypeError, ValueError):
        return None
    spans = word_spans(text)
    hits, after_currency = [], []
    for i, (w, s, _) in enumerate(spans):
        if not _NUMBER_WORD.fullmatch(w):
            continue
        value = normalize_amount(w)
        if value is None or abs(value - target) >= 0.005:
            continue
        hits.append((w, s))
        j = i - 1
        while j >= 0 and spans[j][0] in _SKIP_BEFORE_AMOUNT:
            j -= 1
        if j >= 0 and spans[j][0].lower() in _CURRENCY_WORDS:
            after_currency.append((w, s))
    if after_currency:
        return after_currency[0]
    if len(hits) == 1:
        return hits[0]
    return None


def _on_word_boundaries(spans, start, end):
    return any(s == start for _, s, _ in spans) and any(e == end for _, _, e in spans)


def find_counterparty(text, counterparty):
    """First case-insensitive occurrence on word boundaries; inner whitespace may differ."""
    parts = (counterparty or "").split()
    if not parts:
        return None
    pattern = re.compile(r"\s+".join(re.escape(p) for p in parts), re.IGNORECASE)
    spans = word_spans(text)
    for m in pattern.finditer(text):
        if _on_word_boundaries(spans, m.start(), m.end()):
            return text[m.start():m.end()], m.start()
    return None


def find_transaction_word(text, direction):
    """First word that states `direction` ('debit'/'credit'), strong words before weak ones."""
    spans = word_spans(text)
    for tier in _TYPE_WORDS.get(direction, []):
        for w, s, _ in spans:
            if w.lower() in tier:
                return w, s
    return None


def _parse_final_date(value):
    """Calendar day in India of an ISO-8601 string (UTC timestamps are shifted to IST)."""
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        dt = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is not None:
        dt = dt.astimezone(IST)
    return dt.date()


def _candidate_date(m, kind):
    try:
        if kind == "iso":
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        day, year = int(m.group(1)), int(m.group(4))
        month = _MONTHS.get(m.group(3).lower()) if kind == "dmy_alpha" else int(m.group(3))
        if not month:
            return None
        return date(year + 2000 if year < 100 else year, month, day)
    except ValueError:
        return None


def find_date(text, iso_value):
    """The date written in the SMS that falls on the same day as final_values.date."""
    target = _parse_final_date(iso_value)
    if target is None:
        return None
    spans = word_spans(text)
    found = []
    for pattern, kind in _DATE_PATTERNS:
        for m in pattern.finditer(text):
            if _candidate_date(m, kind) == target and _on_word_boundaries(spans, m.start(), m.end()):
                found.append((m.group(0), m.start()))
    return min(found, key=lambda x: x[1]) if found else None


def find_currency(text, amount_start):
    """Rs / INR / ₹ written right before the amount ('Rs.250' -> 'Rs')."""
    spans = word_spans(text)
    idx = next((i for i, (_, s, _) in enumerate(spans) if s == amount_start), None)
    if idx is None:
        return None
    j = idx - 1
    while j >= 0 and spans[j][0] in _SKIP_BEFORE_AMOUNT:
        j -= 1
    if j >= 0 and spans[j][0].lower() in _CURRENCY_WORDS:
        return spans[j][0], spans[j][1]
    return None


def find_account(text):
    """First masked account / card number: 'XX1234', or the digits after '**' / 'ending' / 'Card'."""
    spans = word_spans(text)
    for w, s, _ in spans:
        if _ACCOUNT_WORD.fullmatch(w):
            return w, s
    for i, (w, s, _) in enumerate(spans):
        if i and _ACCOUNT_DIGITS.fullmatch(w) and (spans[i - 1][0] == "*" or spans[i - 1][0].lower() in ("ending", "card")):
            return w, s
    return None


def find_payment_method(text):
    """First payment-method keyword in the text. 'Dear UPI user' is a greeting, not a method."""
    spans = word_spans(text)
    starts = {s: i for i, (_, s, _) in enumerate(spans)}
    best = None
    for method in _METHODS:
        for m in re.finditer(re.escape(method), text):
            if not _on_word_boundaries(spans, m.start(), m.end()):
                continue
            i = starts[m.start()]
            nxt = spans[i + len(method.split())][0].lower() if i + len(method.split()) < len(spans) else ""
            if method == "UPI" and nxt == "user":
                continue
            if best is None or m.start() < best[1]:
                best = (m.group(0), m.start())
            break
    return best


# ── one row → one example ────────────────────────────────────────────────────

def _place(text, entities):
    """label_entities, plus a check that every entity landed where it was found. None if not."""
    try:
        tokens, tags = label_entities(text, [(surface, label) for surface, label, _ in entities])
    except ValueError:
        return None
    index_at = {s: i for i, (_, s, _) in enumerate(word_spans(text))}
    for _, label, start in entities:
        i = index_at.get(start)
        if i is None or tags[i] != f"B-{label}":
            return None
    return tokens, tags


def _final_values(raw):
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return None
    if not isinstance(raw, dict):
        return None
    try:
        amount = float(raw.get("amount"))
    except (TypeError, ValueError):
        return None
    if not (amount > 0 and amount < 1e9) or raw.get("direction") not in ("debit", "credit"):
        return None
    return {**raw, "amount": amount}


def feedback_to_example(row):
    """
    (example, eval_fields, skip_reason). `example` uses the data/labeled schema;
    `eval_fields` holds the expected amount / merchant / transactionType surfaces for
    financial rows. On skip, example and eval_fields are None and skip_reason says why.
    """
    text = row.get("source_text") or ""
    outcome = row.get("outcome")
    if not text.strip():
        return None, None, "empty_text"

    if outcome == "dismissed":
        tokens = [w for w, _, _ in word_spans(text)]
        return {"text": text, "tokens": tokens, "ner_tags": ["O"] * len(tokens), "is_financial": False}, None, None
    if outcome == "deleted_after_save":
        return None, None, "deleted_after_save"
    if outcome not in FINANCIAL_OUTCOMES:
        return None, None, "unknown_outcome"

    fv = _final_values(row.get("final_values"))
    if fv is None:
        return None, None, "invalid_final_values"

    amount = find_amount(text, fv["amount"])
    if amount is None:
        return None, None, "amount_not_found"
    core = [(amount[0], "AMOUNT", amount[1])]
    fields = {"amount": fv["amount"]}

    if fv.get("counterparty") and str(fv["counterparty"]).strip():
        merchant = find_counterparty(text, str(fv["counterparty"]))
        if merchant is None:
            return None, None, "counterparty_not_found"
        core.append((merchant[0], "MERCHANT", merchant[1]))
        fields["merchant"] = merchant[0]

    placed = _place(text, core)
    if placed is None:
        return None, None, "core_fields_overlap"

    ttype = find_transaction_word(text, fv["direction"])
    if ttype is not None and _place(text, core + [(ttype[0], "TRANSACTION_TYPE", ttype[1])]):
        core.append((ttype[0], "TRANSACTION_TYPE", ttype[1]))
        fields["transactionType"] = ttype[0]

    # Secondary fields: tag when found and placeable, otherwise leave out.
    entities = list(core)
    for found, label in [
        (find_currency(text, amount[1]), "CURRENCY"),
        (find_account(text), "ACCOUNT_REF"),
        (find_date(text, fv.get("date")), "DATE"),
        (find_payment_method(text), "PAYMENT_METHOD"),
    ]:
        if found is not None and _place(text, entities + [(found[0], label, found[1])]):
            entities.append((found[0], label, found[1]))

    tokens, tags = _place(text, entities)
    return {"text": text, "tokens": tokens, "ner_tags": tags, "is_financial": True}, fields, None


# ── dedupe, split, export ────────────────────────────────────────────────────

def latest_per_sms(rows):
    """The last row per (user_id, source_ref) by created_at; ties keep the later row."""
    latest = {}
    for r in rows:
        key = (r.get("user_id"), r.get("source_ref"))
        if key not in latest or (r.get("created_at") or 0) >= (latest[key].get("created_at") or 0):
            latest[key] = r
    return list(latest.values())


def _ref_hash(source_ref):
    return hashlib.sha256(str(source_ref).encode("utf-8")).hexdigest()


def split_for(source_ref):
    """'train' or 'eval', fixed per SMS so a message never moves between splits."""
    return "eval" if int(_ref_hash(source_ref)[:8], 16) % 100 < EVAL_SHARE_PERCENT else "train"


def _eval_row(example, fields, row):
    name = f"feedback {_ref_hash(row.get('source_ref'))[:10]} {row.get('outcome')}"
    out = {"name": name, "text": example["text"], "is_financial": example["is_financial"]}
    if fields:
        out.update(fields)
    return out


def export_rows(rows):
    """(train examples, eval rows, counts). Counts never include text."""
    rows = list(rows)
    counts = Counter(read=len(rows), train=0, eval=0)
    latest = latest_per_sms(rows)
    counts["superseded"] = len(rows) - len(latest)

    train, evals = [], []
    for r in latest:
        example, fields, reason = feedback_to_example(r)
        if example is None:
            counts[f"skipped_{reason}"] += 1
            continue
        counts["financial" if example["is_financial"] else "negative"] += 1
        if split_for(r.get("source_ref")) == "eval":
            evals.append(_eval_row(example, fields, r))
            counts["eval"] += 1
        else:
            train.append(example)
            counts["train"] += 1
    return train, evals, counts


def _write_jsonl(items, path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for item in items:
            f.write(json.dumps(item, ensure_ascii=False) + "\n")


def run(rows, train_out=TRAIN_OUT, eval_out=EVAL_OUT):
    train, evals, counts = export_rows(rows)
    _write_jsonl(train, train_out)
    _write_jsonl(evals, eval_out)
    print("sms_feedback export (counts only):")
    for key in sorted(counts):
        print(f"  {key:>32}: {counts[key]}")
    print(f"  wrote {len(train)} rows -> {Path(train_out).name}, {len(evals)} rows -> {Path(eval_out).name}")
    return counts


# ── database ─────────────────────────────────────────────────────────────────

_QUERY = """
    SELECT user_id, source_ref, sender, source_text, final_values, outcome, created_at
    FROM sms_feedback
    ORDER BY created_at, id
"""


def fetch_rows(database_url):
    """All sms_feedback rows as dicts. Uses psycopg (v3), or psycopg2 if that is what's installed."""
    try:
        import psycopg
        with psycopg.connect(database_url) as conn, conn.cursor() as cur:
            cur.execute(_QUERY)
            cols = [d.name for d in cur.description]
            return [dict(zip(cols, rec)) for rec in cur.fetchall()]
    except ImportError:
        pass
    try:
        import psycopg2
    except ImportError:
        raise SystemExit("Install the Postgres driver: pip install -r requirements.txt (psycopg[binary])")
    conn = psycopg2.connect(database_url)
    try:
        with conn.cursor() as cur:
            cur.execute(_QUERY)
            cols = [d[0] for d in cur.description]
            return [dict(zip(cols, rec)) for rec in cur.fetchall()]
    finally:
        conn.close()


def main(argv=None):
    parser = argparse.ArgumentParser(description="Export sms_feedback as labeled jsonl (prints counts only).")
    parser.add_argument("--train-out", default=str(TRAIN_OUT))
    parser.add_argument("--eval-out", default=str(EVAL_OUT))
    args = parser.parse_args(argv)

    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise SystemExit("DATABASE_URL is not set (see Backend/.env.example).")
    try:
        rows = fetch_rows(database_url)
    except Exception as e:  # driver errors can echo connection details; report the type only
        raise SystemExit(f"Could not read sms_feedback: {type(e).__name__}")
    run(rows, args.train_out, args.eval_out)


if __name__ == "__main__":
    main()
