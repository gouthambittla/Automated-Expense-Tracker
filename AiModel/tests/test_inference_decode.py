"""Decoding model output into an extraction result, with hand-made probabilities (no ONNX needed)."""

import numpy as np

from inference import CONFIDENCE_THRESHOLD, build_result
from sms_tokens import word_spans

LABELS = [
    "O", "B-AMOUNT", "I-AMOUNT", "B-CURRENCY", "B-MERCHANT", "I-MERCHANT",
    "B-DATE", "I-DATE", "B-PAYMENT_METHOD", "I-PAYMENT_METHOD", "B-TRANSACTION_TYPE", "B-ACCOUNT_REF",
]
ID2LABEL = dict(enumerate(LABELS))


def probs_for(tags, p=0.98):
    """One row per word: probability p on the given tag, the rest spread evenly."""
    rows = np.full((len(tags), len(LABELS)), (1 - p) / (len(LABELS) - 1))
    for i, tag in enumerate(tags):
        rows[i, LABELS.index(tag)] = p
    return rows


TEXT = "Rs.1,250.50 debited from A/c XX1234 on 02-Dec-25 to swiggy@icici via UPI"
TAGS = [
    "B-CURRENCY", "O", "B-AMOUNT", "B-TRANSACTION_TYPE", "O", "O", "O", "O", "B-ACCOUNT_REF", "O",
    "B-DATE", "I-DATE", "I-DATE", "I-DATE", "I-DATE", "O", "B-MERCHANT", "O", "B-PAYMENT_METHOD",
]


def test_fields_come_back_as_original_text_with_parsed_amount():
    spans = word_spans(TEXT)
    assert len(spans) == len(TAGS)
    r = build_result(TEXT, spans, np.array([0.02, 0.98]), probs_for(TAGS), ID2LABEL)
    assert r["isFinancial"] is True
    assert r["amount"] == 1250.50
    assert r["currency"] == "INR"
    assert r["merchant"] == "swiggy@icici"
    assert r["date"] == "02-Dec-25"
    assert r["paymentMethod"] == "UPI"
    assert r["transactionType"] == "debited"
    assert r["accountRef"] == "XX1234"
    assert r["confidence"] >= CONFIDENCE_THRESHOLD


def test_missing_amount_is_never_confident_enough_to_auto_save():
    spans = word_spans(TEXT)
    tags = ["O" if t == "B-AMOUNT" else t for t in TAGS]
    r = build_result(TEXT, spans, np.array([0.01, 0.99]), probs_for(tags), ID2LABEL)
    assert r["amount"] is None
    assert r["confidence"] < CONFIDENCE_THRESHOLD


def test_missing_transaction_type_is_sent_to_review():
    spans = word_spans(TEXT)
    tags = ["O" if t == "B-TRANSACTION_TYPE" else t for t in TAGS]
    r = build_result(TEXT, spans, np.array([0.01, 0.99]), probs_for(tags), ID2LABEL)
    assert r["confidence"] < CONFIDENCE_THRESHOLD


def test_confidence_reflects_the_extracted_fields_not_the_easy_o_words():
    # Sure about every "O" word, unsure (0.4) about the amount: must not reach the threshold.
    spans = word_spans(TEXT)
    probs = probs_for(TAGS)
    amount_idx = TAGS.index("B-AMOUNT")
    probs[amount_idx] = probs_for(["B-AMOUNT"], p=0.4)[0]
    r = build_result(TEXT, spans, np.array([0.01, 0.99]), probs, ID2LABEL)
    assert r["amount"] == 1250.50
    assert r["confidence"] < CONFIDENCE_THRESHOLD


def test_non_financial_message_has_no_fields():
    text = "Your OTP for login is 482910. Do not share it."
    spans = word_spans(text)
    r = build_result(text, spans, np.array([0.97, 0.03]), probs_for(["O"] * len(spans)), ID2LABEL)
    assert r["isFinancial"] is False
    assert r["amount"] is None
    assert r["rawEntities"] == {}
    assert r["confidence"] == 0.97
