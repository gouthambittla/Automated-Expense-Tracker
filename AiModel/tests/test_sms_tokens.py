"""Pure text helpers shared by data generation, training and inference (no model needed)."""

import pytest

from sms_tokens import group_entities, label_entities, normalize_amount, word_spans


def words(text):
    return [w for w, _, _ in word_spans(text)]


# ── word_spans ──────────────────────────────────────────────────────────────

def test_currency_prefix_is_split_from_the_amount():
    assert words("Rs.250.50 debited") == ["Rs", ".", "250.50", "debited"]
    assert words("₹1,250 paid") == ["₹", "1,250", "paid"]


def test_trailing_full_stop_is_not_part_of_a_number_or_word():
    assert words("on 29-09-24.") == ["on", "29", "-", "09", "-", "24", "."]
    assert words("at NYKAA.") == ["at", "NYKAA", "."]


def test_indian_grouping_and_decimals_stay_one_token():
    assert words("INR 1,23,456.78 spent") == ["INR", "1,23,456.78", "spent"]


def test_vpa_and_masked_account_stay_one_token():
    assert words("to swiggy@icici from XX1234") == ["to", "swiggy@icici", "from", "XX1234"]


def test_spans_point_back_into_the_original_text():
    text = "Rs.250.50 to SWIGGY."
    for word, start, end in word_spans(text):
        assert text[start:end] == word


# ── label_entities ──────────────────────────────────────────────────────────

def test_amount_glued_to_currency_is_labelled():
    tokens, tags = label_entities("Rs.36312.33 sent to Rahul", [("Rs", "CURRENCY"), ("36312.33", "AMOUNT"), ("Rahul", "MERCHANT")])
    assert dict(zip(tokens, tags)) == {"Rs": "B-CURRENCY", ".": "O", "36312.33": "B-AMOUNT", "sent": "O", "to": "O", "Rahul": "B-MERCHANT"}


def test_date_with_trailing_full_stop_is_labelled():
    tokens, tags = label_entities("spent on 29-09-24. Thanks", [("29-09-24", "DATE")])
    assert tags[tokens.index("29") : tokens.index("24") + 1] == ["B-DATE", "I-DATE", "I-DATE", "I-DATE", "I-DATE"]
    assert tags[tokens.index(".")] == "O"


def test_entity_matches_whole_tokens_only():
    # "500" inside the account number must not be taken as the amount.
    tokens, tags = label_entities("A/c XX5001 debited 500 today", [("500", "AMOUNT")])
    assert tags[tokens.index("500")] == "B-AMOUNT"
    assert tags[tokens.index("XX5001")] == "O"


def test_multi_word_merchant_gets_b_then_i():
    tokens, tags = label_entities("paid at APOLLO PHARMACY on", [("APOLLO PHARMACY", "MERCHANT")])
    assert tags[tokens.index("APOLLO")] == "B-MERCHANT"
    assert tags[tokens.index("PHARMACY")] == "I-MERCHANT"


def test_missing_entity_raises_so_templates_cannot_silently_mislabel():
    with pytest.raises(ValueError):
        label_entities("Rs 500 paid", [("SWIGGY", "MERCHANT")])


# ── normalize_amount ────────────────────────────────────────────────────────

@pytest.mark.parametrize(
    "raw, expected",
    [
        ("173.54", 173.54),
        ("1,250.00", 1250.0),
        ("1,23,456.78", 123456.78),
        ("Rs.1,250.00", 1250.0),
        ("₹ 500", 500.0),
        ("INR 99", 99.0),
        (None, None),
        ("", None),
        ("abc", None),
    ],
)
def test_normalize_amount_keeps_the_decimal_point(raw, expected):
    assert normalize_amount(raw) == expected


# ── group_entities ──────────────────────────────────────────────────────────

def test_group_entities_returns_original_text_not_wordpieces():
    text = "Rs.250.50 debited to swiggy@icici via UPI"
    spans = word_spans(text)
    tags = ["B-CURRENCY", "O", "B-AMOUNT", "B-TRANSACTION_TYPE", "O", "B-MERCHANT", "O", "B-PAYMENT_METHOD"]
    assert group_entities(text, spans, tags) == {
        "CURRENCY": "Rs",
        "AMOUNT": "250.50",
        "TRANSACTION_TYPE": "debited",
        "MERCHANT": "swiggy@icici",
        "PAYMENT_METHOD": "UPI",
    }


def test_group_entities_joins_multi_word_spans_and_keeps_first_occurrence():
    text = "paid at APOLLO PHARMACY limit INR 900"
    spans = word_spans(text)
    tags = ["O", "O", "B-MERCHANT", "I-MERCHANT", "O", "O", "B-AMOUNT"]
    out = group_entities(text, spans, tags)
    assert out["MERCHANT"] == "APOLLO PHARMACY"
    assert out["AMOUNT"] == "900"


def test_group_entities_slices_dates_with_their_separators():
    text = "on 02-Dec-25 at X"
    spans = word_spans(text)
    tags = ["O", "B-DATE", "I-DATE", "I-DATE", "I-DATE", "I-DATE", "O", "O"]
    assert group_entities(text, spans, tags) == {"DATE": "02-Dec-25"}
