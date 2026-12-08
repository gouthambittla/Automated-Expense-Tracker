"""Quality gate for the shipped ONNX model on bank-format SMS (see training/evaluate_formats.py)."""

import pytest

from evaluate_formats import evaluate, load_rows
from inference import get_engine


@pytest.fixture(scope="module")
def report():
    return evaluate(get_engine(), load_rows())


def test_no_wrong_result_is_saved_without_review(report):
    results, _ = report
    unsafe = [x["name"] for x in results if x["unsafe"]]
    assert unsafe == []


def test_classifies_bank_formats(report):
    _, totals = report
    assert totals["classification_acc"] >= 0.9


def test_extracts_the_amount(report):
    _, totals = report
    assert totals["amount_acc"] >= 0.9


def test_extracts_merchant_and_transaction_type(report):
    _, totals = report
    assert totals["merchant_acc"] >= 0.8
    assert totals["type_acc"] >= 0.8
