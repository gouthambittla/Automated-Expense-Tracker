"""Student feature extraction (serve/student_features.py): the rules the TypeScript port must copy."""

import pytest

from student_features import (
    CHAR_PAD,
    CHAR_UNK,
    MAX_CHARS,
    MAX_WORDS,
    PAD,
    SHAPE_TOKENS,
    UNK,
    build_char_vocab,
    build_vocab,
    char_ids_for,
    encode_text,
    encode_words,
    word_key,
)


# ── word_key: lowercase + number/account/UPI shapes ─────────────────────────────

@pytest.mark.parametrize("word,key", [
    ("Debited", "debited"),
    ("SWIGGY", "swiggy"),
    ("A", "a"),
    ("Rs", "rs"),
    ("₹", "₹"),
    ("/", "/"),
    ("500", "<NUM>"),
    ("533712345678", "<NUM>"),
    ("03", "<NUM>"),
    ("250.0", "<NUM.D>"),
    ("1250.50", "<NUM.D>"),
    ("1,250", "<NUM,>"),
    ("1,23,456.78", "<NUM,>"),
    ("1,50,000.00", "<NUM,>"),
    ("XX1234", "<ACCT>"),
    ("xx909", "<ACCT>"),
    ("X1234", "<ACCT>"),
    ("XXXXXX4721", "<ACCT>"),
    ("swiggy@icici", "<UPI>"),
    ("98765@ybl", "<UPI>"),
    ("john.doe-1@okaxis", "<UPI>"),
    # Not shapes: letters mixed into digits, an x with no digits, digits then letters
    ("Aug25", "aug25"),
    ("X", "x"),
    ("xx", "xx"),
    ("1234XX", "1234xx"),
    ("P2A", "p2a"),
    ("icicibank.com", "icicibank.com"),
])
def test_word_key_shapes(word, key):
    assert word_key(word) == key


def test_lowercasing_is_ascii_only():
    # Python's str.lower and JS toLowerCase disagree on some non-ASCII letters, so only A-Z is folded.
    assert word_key("ÄBC") == "Äbc"


def test_masked_card_with_star_splits_into_star_and_number():
    # word_spans splits "*1234" into "*" and "1234": documented, the TS port relies on it.
    enc = encode_text("Card *1234 used", build_vocab([["card", "used"]] * 2), build_char_vocab())
    assert [w for w, _, _ in enc["spans"]] == ["Card", "*", "1234", "used"]


# ── vocabularies ────────────────────────────────────────────────────────────────

def test_vocab_reserves_pad_unk_and_shapes_then_sorts_by_frequency():
    words = [["Paid", "Rs", "500", "to", "SWIGGY"], ["paid", "rs", "1,200", "to", "zomato"], ["Paid", "Rs", "9.5"]]
    vocab = build_vocab(words, min_freq=2)
    assert vocab["<PAD>"] == PAD == 0
    assert vocab["<UNK>"] == UNK == 1
    assert [vocab[t] for t in SHAPE_TOKENS] == list(range(2, 2 + len(SHAPE_TOKENS)))
    # paid x3, rs x3, to x2; swiggy and zomato appear once and are dropped
    rest = [w for w, _ in sorted(vocab.items(), key=lambda kv: kv[1])][2 + len(SHAPE_TOKENS):]
    assert rest == ["paid", "rs", "to"]
    assert "swiggy" not in vocab


def test_vocab_ties_break_alphabetically():
    vocab = build_vocab([["b", "a"], ["a", "b"]], min_freq=2)
    assert vocab["a"] < vocab["b"]


def test_char_vocab_is_fixed_printable_ascii_plus_rupee():
    cv = build_char_vocab()
    assert cv["<PAD>"] == CHAR_PAD == 0
    assert cv["<UNK>"] == CHAR_UNK == 1
    assert cv["!"] == 2
    assert cv["~"] == 2 + (0x7E - 0x21)
    assert cv["₹"] == len(cv) - 1
    assert " " not in cv


def test_char_ids_keep_case_truncate_and_pad():
    cv = build_char_vocab()
    ids = char_ids_for("Ab", cv)
    assert len(ids) == MAX_CHARS
    assert ids[:2] == [cv["A"], cv["b"]]
    assert ids[2:] == [CHAR_PAD] * (MAX_CHARS - 2)

    long = char_ids_for("abcdefghijklmnopqrstuvwxyz", cv)
    assert long == [cv[c] for c in "abcdefghijklmnop"]

    assert char_ids_for("é₹", cv)[:2] == [CHAR_UNK, cv["₹"]]


# ── encoding ────────────────────────────────────────────────────────────────────

def test_encode_words_looks_up_vocab_and_falls_back_to_unk():
    vocab = build_vocab([["debited", "by", "rs"]] * 2)
    enc = encode_words(["Debited", "by", "Rs", "500", "SWIGGY", "XX1234"], vocab, build_char_vocab())
    assert enc["word_ids"] == [vocab["debited"], vocab["by"], vocab["rs"], vocab["<NUM>"], UNK, vocab["<ACCT>"]]
    assert enc["mask"] == [1] * 6
    assert len(enc["char_ids"]) == 6
    assert all(len(c) == MAX_CHARS for c in enc["char_ids"])


def test_encode_truncates_to_max_words():
    vocab = build_vocab([["a"]] * 2)
    enc = encode_words(["a"] * (MAX_WORDS + 10), vocab, build_char_vocab())
    assert len(enc["word_ids"]) == MAX_WORDS
    assert len(enc["char_ids"]) == MAX_WORDS
    assert enc["mask"] == [1] * MAX_WORDS


def test_encode_empty_text_is_one_masked_pad_position():
    enc = encode_text("   ", build_vocab([["a"]] * 2), build_char_vocab())
    assert enc["spans"] == []
    assert enc["word_ids"] == [PAD]
    assert enc["char_ids"] == [[CHAR_PAD] * MAX_CHARS]
    assert enc["mask"] == [0]


def test_encode_text_keeps_all_spans_even_past_truncation():
    text = " ".join(["a"] * (MAX_WORDS + 3))
    enc = encode_text(text, build_vocab([["a"]] * 2), build_char_vocab())
    assert len(enc["spans"]) == MAX_WORDS + 3
    assert len(enc["word_ids"]) == MAX_WORDS
