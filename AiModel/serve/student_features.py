r"""
Text -> input ids for the on-device student model (sms_student.onnx).

Pure Python, no torch / numpy import: this file is the reference for the TypeScript port
(Frontend src/sms/model/features.ts), which must produce identical ids. The parity
fixtures (model/student/parity_fixtures.json, made by training/make_parity_fixtures.py)
pin the behaviour down; change these rules only together with a retrain and new fixtures.

SPEC (exact rules)
==================

1. Words. Split the SMS with sms_tokens.word_spans (same regex as the teacher). Keep at
   most MAX_WORDS = 96 words for the model; later words are not fed in and are tagged "O".
   Note: a masked card "*1234" is two words, "*" and "1234".

2. Word key (vocabulary lookup string), checked in this order on the ORIGINAL word:
   a. contains "@"                        -> "<UPI>"    (UPI VPA: swiggy@icici, 98765@ybl)
   b. ^[0-9]+$                            -> "<NUM>"    (500, 533712345678)
   c. ^[0-9]+\.[0-9]+$                    -> "<NUM.D>"  (250.0, 1250.50)
   d. ^[0-9]+(,[0-9]+)+(\.[0-9]+)?$       -> "<NUM,>"   (1,250  1,23,456.78)
   e. ^[xX]+[0-9]+$                       -> "<ACCT>"   (XX1234, xx909, X1234)
   f. otherwise the word with ASCII A-Z lowercased (only A-Z; other characters unchanged,
      because Python str.lower and JS toLowerCase differ on some non-ASCII letters).
   UPI decision: the whole VPA maps to one <UPI> token. The handle (@ybl, @icici) says
   nothing about the transaction, and payee names are open-ended, so a single shape token
   generalises; the char-CNN still sees the raw VPA to tell merchant VPAs apart.

3. Word ids (vocab.json): "<PAD>"=0, "<UNK>"=1, then the shape tokens in the order
   <NUM>, <NUM.D>, <NUM,>, <ACCT>, <UPI> (ids 2..6), then every training word key seen
   at least min_freq (2) times, sorted by descending count then ascending key. A key not
   in vocab.json -> 1 (<UNK>).

4. Char ids (char_vocab.json): fixed, not learned from data. "<PAD>"=0, "<UNK>"=1,
   printable ASCII "!" (0x21) .. "~" (0x7E) -> 2..95, "₹" (U+20B9) -> 96. Chars come from
   the ORIGINAL word (case kept: case helps spot merchant names). Iterate by Unicode code
   point (JS: Array.from(word), not word[i]). Take the first MAX_CHARS = 16 code points,
   unknown ones -> 1, then right-pad with 0 to exactly 16.

5. Tensors: word_ids [1, N], char_ids [1, N, 16], mask [1, N], all int64, where
   N = min(len(words), 96) and mask is all 1. A text with no words is encoded as one
   padding position: word_ids [[0]], char_ids [[[0]*16]], mask [[0]].

6. Decoding (serve/student_inference.py + extract_result.build_result):
   - No words at all -> do NOT run the model; cls_probs = [1, 0] (not financial).
   - Otherwise softmax cls_logits[0] and each row of ner_logits[0] (float64).
   - Words past MAX_WORDS get probability 1.0 on "O" (id 0).
   - Tag per word = argmax (first index on ties); labels from label_map.json.
   - Then build_result: group_entities, normalize_amount, and the shared confidence formula.
"""

import re
from collections import Counter

from sms_tokens import word_spans

MAX_WORDS = 96
MAX_CHARS = 16

PAD, UNK = 0, 1
CHAR_PAD, CHAR_UNK = 0, 1
SHAPE_TOKENS = ["<NUM>", "<NUM.D>", "<NUM,>", "<ACCT>", "<UPI>"]

_NUM = re.compile(r"[0-9]+")
_NUM_DECIMAL = re.compile(r"[0-9]+\.[0-9]+")
_NUM_GROUPED = re.compile(r"[0-9]+(?:,[0-9]+)+(?:\.[0-9]+)?")
_ACCOUNT = re.compile(r"[xX]+[0-9]+")
_ASCII_UPPER = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")


def word_key(word: str) -> str:
    """The vocabulary lookup string for one word (spec rule 2)."""
    if "@" in word:
        return "<UPI>"
    if _NUM.fullmatch(word):
        return "<NUM>"
    if _NUM_DECIMAL.fullmatch(word):
        return "<NUM.D>"
    if _NUM_GROUPED.fullmatch(word):
        return "<NUM,>"
    if _ACCOUNT.fullmatch(word):
        return "<ACCT>"
    return word.translate(_ASCII_UPPER)


def build_vocab(word_lists, min_freq: int = 2) -> dict[str, int]:
    """Word vocabulary from training words (spec rule 3)."""
    counts = Counter(word_key(w) for words in word_lists for w in words)
    vocab = {"<PAD>": PAD, "<UNK>": UNK}
    for token in SHAPE_TOKENS:
        vocab[token] = len(vocab)
    kept = [(k, c) for k, c in counts.items() if c >= min_freq and k not in vocab]
    for key, _ in sorted(kept, key=lambda kc: (-kc[1], kc[0])):
        vocab[key] = len(vocab)
    return vocab


def build_char_vocab() -> dict[str, int]:
    """Fixed character vocabulary (spec rule 4)."""
    vocab = {"<PAD>": CHAR_PAD, "<UNK>": CHAR_UNK}
    for code in range(0x21, 0x7F):
        vocab[chr(code)] = len(vocab)
    vocab["₹"] = len(vocab)
    return vocab


def char_ids_for(word: str, char_vocab: dict[str, int]) -> list[int]:
    """Exactly MAX_CHARS char ids for one word (spec rule 4)."""
    ids = [char_vocab.get(ch, CHAR_UNK) for ch in list(word)[:MAX_CHARS]]
    return ids + [CHAR_PAD] * (MAX_CHARS - len(ids))


def encode_words(words, vocab: dict[str, int], char_vocab: dict[str, int]) -> dict:
    """Ids for a word list, truncated to MAX_WORDS (spec rules 3-5), as plain lists."""
    words = list(words)[:MAX_WORDS]
    if not words:
        return {"word_ids": [PAD], "char_ids": [[CHAR_PAD] * MAX_CHARS], "mask": [0]}
    return {
        "word_ids": [vocab.get(word_key(w), UNK) for w in words],
        "char_ids": [char_ids_for(w, char_vocab) for w in words],
        "mask": [1] * len(words),
    }


def encode_text(text: str, vocab: dict[str, int], char_vocab: dict[str, int]) -> dict:
    """word_spans(text) (all of them, untruncated) plus the model ids for the first MAX_WORDS."""
    spans = word_spans(text)
    enc = encode_words([w for w, _, _ in spans], vocab, char_vocab)
    return {"spans": spans, **enc}
