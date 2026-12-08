"""train.py mixes exported user feedback into training, oversampled."""

import json

from train import FEEDBACK_OVERSAMPLE, with_feedback

SYNTHETIC = [{"text": "a", "tokens": ["a"], "ner_tags": ["O"], "is_financial": False}]
FEEDBACK = [
    {"text": "b", "tokens": ["b"], "ner_tags": ["O"], "is_financial": False},
    {"text": "c", "tokens": ["c"], "ner_tags": ["O"], "is_financial": False},
]


def test_without_a_feedback_file_training_data_is_unchanged(tmp_path):
    data, n = with_feedback(SYNTHETIC, tmp_path / "missing.jsonl")
    assert data == SYNTHETIC and n == 0


def test_feedback_rows_are_repeated_five_times(tmp_path):
    path = tmp_path / "feedback.jsonl"
    path.write_text("".join(json.dumps(r) + "\n" for r in FEEDBACK), encoding="utf-8")
    data, n = with_feedback(SYNTHETIC, path)
    assert FEEDBACK_OVERSAMPLE == 5
    assert n == 2
    assert len(data) == 1 + 2 * 5
    assert sum(r["text"] == "b" for r in data) == 5
    assert data[0] == SYNTHETIC[0]
