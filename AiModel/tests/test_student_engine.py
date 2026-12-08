"""The exported student model: same contract as the teacher, and the same bank-format gate."""

from pathlib import Path

import numpy as np
import pytest

from extract_result import build_result
from student_features import MAX_WORDS

STUDENT_DIR = Path(__file__).resolve().parent.parent / "model" / "student"
needs_model = pytest.mark.skipif(not (STUDENT_DIR / "sms_student.onnx").exists(),
                                 reason="student model not trained/exported yet")


@pytest.fixture(scope="module")
def engine():
    from student_inference import get_student_engine
    return get_student_engine()


@needs_model
def test_output_has_the_same_keys_as_the_teacher(engine):
    text = "Rs.250 debited from A/c XX1234 to swiggy@icici on 03-12-26"
    teacher_shape = build_result(text, [], np.array([0.9, 0.1]), np.zeros((0, 12)), {0: "O"})
    assert set(engine.extract(text)) == set(teacher_shape)


@needs_model
def test_empty_text_is_not_financial_without_running_the_model(engine):
    r = engine.extract("   ")
    assert r["isFinancial"] is False
    assert r["rawEntities"] == {}


@needs_model
def test_words_past_the_limit_are_tagged_o(engine):
    text = " ".join(["hello"] * MAX_WORDS + ["Rs", "500", "debited"])
    enc, _, word_probs = engine.run(text)
    assert word_probs.shape[0] == len(enc["spans"]) == MAX_WORDS + 3
    assert (word_probs[MAX_WORDS:, 0] == 1.0).all()


@needs_model
def test_student_passes_the_bank_format_gate(engine):
    from evaluate_formats import evaluate, load_rows

    results, totals = evaluate(engine, load_rows())
    assert [x["name"] for x in results if x["unsafe"]] == []
    assert totals["classification_acc"] >= 0.9
    assert totals["amount_acc"] >= 0.9
    assert totals["merchant_acc"] >= 0.8
    assert totals["type_acc"] >= 0.8


def test_teacher_distillation_flag_is_an_explicit_stub():
    from train_student import parse_args, train

    with pytest.raises(NotImplementedError, match="distillation"):
        train(parse_args(["--teacher", "soft_labels.jsonl"]))
