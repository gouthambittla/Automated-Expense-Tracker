"""Mapping sms_feedback rows to labeled examples (data/export_feedback.py). No database needed."""

import json

import pytest

import export_feedback as ef
from sms_tokens import word_spans

SBI_DEBIT = (
    "Dear UPI user A/C X1234 debited by 250.0 on date 03Dec25 trf to SWIGGY "
    "Refno 533712345678. If not u? call 1800111109. -SBI"
)
ICICI_DEBIT = (
    "ICICI Bank Acct XX234 debited for Rs 1,234.50 on 02-Dec-25; ZOMATO credited. "
    "UPI:533798765432. Call 18002662 for dispute. SMS BLOCK 234 to 9215676766."
)
HDFC_DEBIT = "Rs.1234.5 debited from a/c **5678 on 05/12/25 to VPA zomato@hdfcbank. Not you? Call 18002586161"


def fv(amount, direction="debit", counterparty=None, date="2025-12-03T10:00:00+05:30"):
    return {"amount": amount, "direction": direction, "counterparty": counterparty,
            "date": date, "entryType": "expense", "category": None}


def row(text, final_values, outcome="confirmed_unchanged", source_ref="ref-1", user_id=1, created_at=0):
    return {"user_id": user_id, "source_ref": source_ref, "sender": "AD-SBIUPI", "source_text": text,
            "final_values": final_values, "outcome": outcome, "created_at": created_at}


def tag_of(example, surface_word):
    return example["ner_tags"][example["tokens"].index(surface_word)]


# ── finders ──────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("text,amount,expected", [
    (ICICI_DEBIT, 1234.5, "1,234.50"),
    (HDFC_DEBIT, 1234.5, "1234.5"),
    (SBI_DEBIT, 250, "250.0"),
    ("Rs.52000 credited", 52000.0, "52000"),
])
def test_find_amount_matches_bank_number_forms(text, amount, expected):
    surface, start = ef.find_amount(text, amount)
    assert surface == expected
    assert text[start:start + len(surface)] == expected


def test_find_amount_prefers_the_number_after_a_currency_marker():
    text = "Txn 499 ok: Rs 499.00 debited from XX12"
    surface, start = ef.find_amount(text, 499)
    assert surface == "499.00"


def test_find_amount_rejects_missing_and_ambiguous_values():
    assert ef.find_amount(SBI_DEBIT, 999.0) is None
    # same value twice, no currency marker to tell them apart
    assert ef.find_amount("debited 500 and 500.00 refunded", 500) is None
    # a digit run inside a longer word or number is not the amount
    assert ef.find_amount("Refno 533712345678 X250", 250) is None


def test_find_counterparty_is_case_insensitive_and_returns_the_text_surface():
    surface, start = ef.find_counterparty(SBI_DEBIT, "Swiggy")
    assert surface == "SWIGGY"
    assert SBI_DEBIT[start:start + 6] == "SWIGGY"
    assert ef.find_counterparty(HDFC_DEBIT, "zomato@hdfcbank")[0] == "zomato@hdfcbank"
    assert ef.find_counterparty("paid to RAHUL   K via UPI", "rahul k")[0] == "RAHUL   K"


def test_find_counterparty_needs_word_boundaries():
    assert ef.find_counterparty("paid to AMAZONPAY", "AMAZON") is None
    assert ef.find_counterparty(SBI_DEBIT, "Groceries") is None
    assert ef.find_counterparty(SBI_DEBIT, "  ") is None


def test_find_transaction_word_follows_the_direction():
    assert ef.find_transaction_word(ICICI_DEBIT, "debit")[0] == "debited"
    assert ef.find_transaction_word(ICICI_DEBIT, "credit")[0] == "credited"
    assert ef.find_transaction_word("You paid ₹99 to Rahul", "debit")[0] == "paid"
    assert ef.find_transaction_word("Amount moved to Rahul", "debit") is None
    # 'Credit Card' is not a credit
    assert ef.find_transaction_word("Rs 50 on your Credit Card", "credit") is None


@pytest.mark.parametrize("text,iso,expected", [
    (SBI_DEBIT, "2025-12-03T10:00:00+05:30", "03Dec25"),
    (ICICI_DEBIT, "2025-12-02", "02-Dec-25"),
    (HDFC_DEBIT, "2025-12-05T09:00:00Z", "05/12/25"),
    # 20:00 UTC on the 2nd is the 3rd in India
    ("debited on 03-12-2025 at ATM", "2025-12-02T20:00:00Z", "03-12-2025"),
])
def test_find_date_matches_the_calendar_day(text, iso, expected):
    assert ef.find_date(text, iso)[0] == expected


def test_find_date_ignores_other_days_and_bad_input():
    assert ef.find_date(SBI_DEBIT, "2025-11-20T10:00:00Z") is None
    assert ef.find_date(SBI_DEBIT, "not a date") is None
    assert ef.find_date(SBI_DEBIT, None) is None


# ── one feedback row → one example ───────────────────────────────────────────

def test_confirmed_row_becomes_a_bio_example_in_the_training_schema():
    example, fields, reason = ef.feedback_to_example(row(SBI_DEBIT, fv(250.0, counterparty="swiggy")))
    assert reason is None
    assert set(example) == {"text", "tokens", "ner_tags", "is_financial"}
    assert example["is_financial"] is True
    assert example["tokens"] == [w for w, _, _ in word_spans(SBI_DEBIT)]
    assert len(example["tokens"]) == len(example["ner_tags"])
    assert tag_of(example, "250.0") == "B-AMOUNT"
    assert tag_of(example, "SWIGGY") == "B-MERCHANT"
    assert tag_of(example, "debited") == "B-TRANSACTION_TYPE"
    assert tag_of(example, "X1234") == "B-ACCOUNT_REF"
    assert tag_of(example, "03") == "B-DATE" and tag_of(example, "Dec25") == "I-DATE"
    assert fields == {"amount": 250.0, "merchant": "SWIGGY", "transactionType": "debited"}


def test_currency_account_and_method_follow_the_synthetic_conventions():
    example, _, _ = ef.feedback_to_example(row(ICICI_DEBIT, fv(1234.5, counterparty="ZOMATO", date="2025-12-02")))
    assert tag_of(example, "Rs") == "B-CURRENCY"
    assert tag_of(example, "1,234.50") == "B-AMOUNT"
    assert tag_of(example, "XX234") == "B-ACCOUNT_REF"
    assert tag_of(example, "UPI") == "B-PAYMENT_METHOD"
    # the payee's 'credited' is not the transaction type of a debit
    assert tag_of(example, "credited") == "O"
    # only the first masked account is the account; 'SMS BLOCK 234' is not
    assert example["ner_tags"].count("B-ACCOUNT_REF") == 1

    example, _, _ = ef.feedback_to_example(row(HDFC_DEBIT, fv(1234.5, counterparty="zomato@hdfcbank")))
    assert tag_of(example, "5678") == "B-ACCOUNT_REF"
    assert tag_of(example, "Rs") == "B-CURRENCY"


def test_sbi_upi_user_greeting_is_not_a_payment_method():
    example, _, _ = ef.feedback_to_example(row(SBI_DEBIT, fv(250.0)))
    assert "B-PAYMENT_METHOD" not in example["ner_tags"]


def test_null_counterparty_still_exports_without_a_merchant():
    example, fields, reason = ef.feedback_to_example(row(SBI_DEBIT, fv(250.0, counterparty=None)))
    assert reason is None
    assert "B-MERCHANT" not in example["ner_tags"]
    assert "merchant" not in fields


def test_dismissed_row_is_a_negative_with_no_entities():
    example, fields, reason = ef.feedback_to_example(row(SBI_DEBIT, None, outcome="dismissed"))
    assert reason is None
    assert example["is_financial"] is False
    assert set(example["ner_tags"]) == {"O"}
    assert example["tokens"] == [w for w, _, _ in word_spans(SBI_DEBIT)]
    assert fields is None


@pytest.mark.parametrize("r,reason", [
    (row(SBI_DEBIT, fv(999.0)), "amount_not_found"),
    (row(SBI_DEBIT, fv(250.0, counterparty="Groceries")), "counterparty_not_found"),
    (row(SBI_DEBIT, None, outcome="deleted_after_save"), "deleted_after_save"),
    (row(SBI_DEBIT, None, outcome="edited_in_review"), "invalid_final_values"),
    (row(SBI_DEBIT, fv(-5.0)), "invalid_final_values"),
    (row(SBI_DEBIT, fv(250.0, direction="sideways")), "invalid_final_values"),
    (row("", fv(250.0)), "empty_text"),
    (row(SBI_DEBIT, fv(250.0), outcome="something_new"), "unknown_outcome"),
])
def test_rows_that_cannot_be_placed_are_skipped_with_a_reason(r, reason):
    example, fields, got = ef.feedback_to_example(r)
    assert example is None and fields is None
    assert got == reason


def test_final_values_may_arrive_as_a_json_string():
    example, _, reason = ef.feedback_to_example(row(SBI_DEBIT, json.dumps(fv(250.0))))
    assert reason is None and example["is_financial"] is True


# ── dedupe, split, export ────────────────────────────────────────────────────

def test_latest_outcome_per_sms_wins():
    rows = [
        row(SBI_DEBIT, fv(250.0), outcome="confirmed_unchanged", created_at=1),
        row(SBI_DEBIT, fv(250.0, counterparty="SWIGGY"), outcome="edited_after_save", created_at=2),
        row(SBI_DEBIT, fv(250.0), source_ref="ref-1", user_id=2, created_at=1),
    ]
    latest = ef.latest_per_sms(rows)
    assert len(latest) == 2
    mine = [r for r in latest if r["user_id"] == 1][0]
    assert mine["outcome"] == "edited_after_save"


def test_split_is_deterministic_and_about_80_20():
    refs = [f"sms-{i}" for i in range(2000)]
    first = [ef.split_for(r) for r in refs]
    assert first == [ef.split_for(r) for r in refs]
    share = first.count("train") / len(refs)
    assert 0.75 < share < 0.85
    assert set(first) == {"train", "eval"}


def test_export_routes_rows_and_counts_reasons():
    rows = [
        row(SBI_DEBIT, fv(250.0, counterparty="SWIGGY"), source_ref=f"a{i}") for i in range(30)
    ] + [
        row(SBI_DEBIT, None, outcome="dismissed", source_ref=f"d{i}") for i in range(10)
    ] + [
        row(SBI_DEBIT, fv(999.0), source_ref="bad"),
    ]
    train, evals, counts = ef.export_rows(rows)
    assert counts["read"] == 41
    assert counts["skipped_amount_not_found"] == 1
    assert counts["train"] + counts["eval"] == 40
    assert len(train) == counts["train"] and len(evals) == counts["eval"]
    assert all(set(t) == {"text", "tokens", "ner_tags", "is_financial"} for t in train)

    for e in evals:
        assert set(e) >= {"name", "text", "is_financial"}
        if e["is_financial"]:
            assert e["amount"] == 250.0 and e["merchant"] == "SWIGGY" and e["transactionType"] == "debited"
        else:
            assert "amount" not in e
        # eval names identify the row without quoting the SMS
        assert "SWIGGY" not in e["name"] and "debited" not in e["name"]


def test_eval_rows_work_with_evaluate_formats():
    from evaluate_formats import evaluate

    class Echo:
        def extract(self, text):
            return {"isFinancial": True, "confidence": 0.5, "amount": 250.0, "merchant": "SWIGGY",
                    "transactionType": "debited"}

    _, evals, _ = ef.export_rows([row(SBI_DEBIT, fv(250.0, counterparty="SWIGGY"), source_ref=f"x{i}")
                                  for i in range(20)])
    assert evals
    _, totals = evaluate(Echo(), evals)
    assert totals["amount_acc"] == 1.0 and totals["unsafe"] == 0


def test_run_writes_files_and_prints_only_counts(tmp_path, capsys):
    rows = [row(SBI_DEBIT, fv(250.0, counterparty="SWIGGY"), source_ref=f"r{i}") for i in range(20)]
    rows.append(row(SBI_DEBIT, None, outcome="dismissed", source_ref="neg"))
    train_out, eval_out = tmp_path / "labeled" / "feedback.jsonl", tmp_path / "eval" / "real_feedback.jsonl"
    ef.run(rows, train_out, eval_out)

    written = [json.loads(line) for p in (train_out, eval_out) for line in p.read_text(encoding="utf-8").splitlines()]
    assert len(written) == 21

    out = capsys.readouterr().out
    assert out.strip()
    for fragment in ("SWIGGY", "Dear UPI user", "X1234", "533712345678"):
        assert fragment not in out


def test_hdfc_card_number_after_the_word_card_is_the_account():
    text = "Spent Rs.1,250 On HDFC Bank Card 4321 At AMAZON On 2025-12-05:14:22:10 Bal Rs.50000"
    example, fields, reason = ef.feedback_to_example(row(text, fv(1250.0, counterparty="Amazon", date="2025-12-05")))
    assert reason is None
    assert tag_of(example, "4321") == "B-ACCOUNT_REF"
    assert tag_of(example, "Card") == "B-PAYMENT_METHOD"
    assert tag_of(example, "Spent") == "B-TRANSACTION_TYPE"
    assert tag_of(example, "1,250") == "B-AMOUNT"
    assert example["ner_tags"][example["tokens"].index("2025")] == "B-DATE"
