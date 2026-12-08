"""
Word-level text helpers shared by data generation, training and inference.

The model is trained on words (each word -> one BIO tag) and served on the same words,
so both sides must split text identically. Every word keeps its character offsets, which
lets inference return entities as slices of the original SMS instead of joined WordPieces.
"""

import re

# Order matters: the first alternative that matches at a position wins.
_WORD_RE = re.compile(
    r"[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z][A-Za-z0-9]*"   # UPI VPA: swiggy@icici, 98765@ybl
    r"|\d+(?:,\d+)*(?:\.\d+)?"                            # number: 500, 1,23,456.78 (no trailing '.')
    r"|[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*"  # word: XX1234, icicibank.com ('Rs.250' -> 'Rs')
    r"|[^\sA-Za-z0-9_]"                                   # any other single character: . - / ₹ * : ;
)

_NUMBER_RE = re.compile(r"\d+(?:,\d+)*(?:\.\d+)?")


def word_spans(text: str) -> list[tuple[str, int, int]]:
    """Words of `text` with their [start, end) character offsets."""
    return [(m.group(0), m.start(), m.end()) for m in _WORD_RE.finditer(text)]


def label_entities(text: str, entities: list[tuple[str, str]]) -> tuple[list[str], list[str]]:
    """
    Words and BIO tags for `text`. Each entity (surface string, label) is located by
    character offsets and must start and end on word boundaries; the first such
    occurrence is tagged. Raises ValueError when an entity can't be placed, so a broken
    template fails loudly instead of producing an unlabelled example.
    """
    spans = word_spans(text)
    starts = {s for _, s, _ in spans}
    ends = {e for _, _, e in spans}
    tags = ["O"] * len(spans)

    for surface, label in entities:
        pos = text.find(surface)
        placed = False
        while pos != -1:
            end = pos + len(surface)
            covered = [i for i, (_, s, e) in enumerate(spans) if s >= pos and e <= end]
            if pos in starts and end in ends and covered and all(tags[i] == "O" for i in covered):
                tags[covered[0]] = f"B-{label}"
                for i in covered[1:]:
                    tags[i] = f"I-{label}"
                placed = True
                break
            pos = text.find(surface, pos + 1)
        if not placed:
            raise ValueError(f"entity {label}={surface!r} not found on word boundaries")

    return [w for w, _, _ in spans], tags


def group_entities(text: str, spans: list[tuple[str, int, int]], tags: list[str]) -> dict[str, str]:
    """
    Turns word-level BIO tags back into {label: original text}. Keeps the first
    occurrence of each label (e.g. the spent amount, not the available limit later on).
    """
    found: dict[str, str] = {}
    label, start, end = None, 0, 0

    def close():
        if label and label not in found:
            found[label] = text[start:end]

    for (_, s, e), tag in zip(spans, tags):
        if tag.startswith("I-") and label == tag[2:]:
            end = e
            continue
        close()
        if tag.startswith(("B-", "I-")):
            label, start, end = tag[2:], s, e
        else:
            label = None
    close()
    return found


def normalize_amount(raw: str | None) -> float | None:
    """'Rs.1,23,456.78' -> 123456.78. Keeps the decimal point; None when there is no number."""
    if not raw:
        return None
    m = _NUMBER_RE.search(raw)
    if not m:
        return None
    try:
        return float(m.group(0).replace(",", ""))
    except ValueError:
        return None
