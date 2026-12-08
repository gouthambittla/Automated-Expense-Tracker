"""
model/student/parity_fixtures.json must regenerate exactly from student_features (ids) and
the shipped student model (tags, extract). The TypeScript port is tested against the same file.
"""

import json
from pathlib import Path

import pytest

from student_features import encode_text, word_key

STUDENT_DIR = Path(__file__).resolve().parent.parent / "model" / "student"
FIXTURES = STUDENT_DIR / "parity_fixtures.json"

pytestmark = pytest.mark.skipif(
    not (FIXTURES.exists() and (STUDENT_DIR / "sms_student.onnx").exists()),
    reason="student model not trained/exported yet",
)


@pytest.fixture(scope="module")
def fixtures():
    with open(FIXTURES, encoding="utf-8") as f:
        return json.load(f)


@pytest.fixture(scope="module")
def vocabs():
    with open(STUDENT_DIR / "vocab.json", encoding="utf-8") as f:
        vocab = json.load(f)
    with open(STUDENT_DIR / "char_vocab.json", encoding="utf-8") as f:
        char_vocab = json.load(f)
    return vocab, char_vocab


def test_fixture_set_is_varied(fixtures):
    cases = fixtures["cases"]
    assert len(cases) >= 30
    assert any(c["mask"] == [0] for c in cases)                       # empty text
    assert any(len(c["spans"]) > fixtures["max_words"] for c in cases)  # truncation
    keys = {k for c in cases for k in c["word_keys"]}
    assert {"<NUM>", "<NUM.D>", "<NUM,>", "<ACCT>", "<UPI>"} <= keys
    assert any(1 in c["word_ids"] for c in cases)                     # an out-of-vocab word
    assert any(c["extract"]["isFinancial"] for c in cases)
    assert any(not c["extract"]["isFinancial"] for c in cases)


def test_features_regenerate_exactly(fixtures, vocabs):
    vocab, char_vocab = vocabs
    for case in fixtures["cases"]:
        enc = encode_text(case["text"], vocab, char_vocab)
        assert [[w, s, e] for w, s, e in enc["spans"]] == case["spans"], case["name"]
        assert [word_key(w) for w, _, _ in enc["spans"]][: fixtures["max_words"]] == case["word_keys"], case["name"]
        assert enc["word_ids"] == case["word_ids"], case["name"]
        assert enc["char_ids"] == case["char_ids"], case["name"]
        assert enc["mask"] == case["mask"], case["name"]


def test_whole_file_regenerates_deterministically(fixtures):
    from make_parity_fixtures import build_fixtures

    assert build_fixtures() == fixtures
