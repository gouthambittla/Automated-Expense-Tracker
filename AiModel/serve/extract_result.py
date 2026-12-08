"""
Model probabilities -> extraction result. Shared by the DistilBERT teacher
(serve/inference.py) and the on-device student (serve/student_inference.py), so both
engines return the same dict and use the same confidence formula. The TypeScript port
(Frontend src/sms/model/decode.ts) must mirror build_result exactly.

Only numpy and sms_tokens are imported here: no torch, no transformers, no onnxruntime.
"""

import numpy as np

from sms_tokens import group_entities, normalize_amount

CONFIDENCE_THRESHOLD = 0.85

# Below the threshold whatever the model's certainty: an expense without an amount or
# without a debit/credit word can't be saved blindly.
_CAP_NO_AMOUNT = 0.5
_CAP_NO_TRANSACTION_TYPE = 0.8

_CURRENCY = {"rs": "INR", "inr": "INR", "₹": "INR"}


def softmax(logits):
    exp = np.exp(logits - np.max(logits, axis=-1, keepdims=True))
    return exp / exp.sum(axis=-1, keepdims=True)


def build_result(text, spans, cls_probs, word_probs, id2label, inference_ms=0):
    """
    Extraction result from model probabilities.

    spans: word_spans(text). cls_probs: [p_not_financial, p_financial].
    word_probs: (len(spans), n_labels) NER probabilities, one row per word.

    confidence = 0.4 * cls_conf + 0.6 * field_conf, where field_conf is the mean
    probability of the non-O words, lowered to the weakest AMOUNT / TRANSACTION_TYPE
    word; then capped at 0.5 with no parseable amount and 0.8 with no TRANSACTION_TYPE.
    Non-financial results carry the classifier confidence only, and no fields.
    """
    is_financial = bool(np.argmax(cls_probs) == 1)
    cls_confidence = float(cls_probs[1] if is_financial else cls_probs[0])

    entities = {}
    confidence = round(cls_confidence, 4)
    if is_financial and len(spans):
        tag_ids = np.argmax(word_probs, axis=-1)
        tags = [id2label[int(t)] for t in tag_ids]
        entities = group_entities(text, spans, tags)

        # Certainty on the words tagged as fields, not on the many easy "O" words.
        field_probs = [float(word_probs[i, t]) for i, t in enumerate(tag_ids) if tags[i] != "O"]
        field_confidence = float(np.mean(field_probs)) if field_probs else 0.0
        # The amount and debit/credit word decide whether a record is usable: the
        # weakest of them bounds the result, so one shaky amount isn't averaged away.
        key_probs = [
            float(word_probs[i, t]) for i, t in enumerate(tag_ids)
            if tags[i][2:] in ("AMOUNT", "TRANSACTION_TYPE")
        ]
        if key_probs:
            field_confidence = min(field_confidence, min(key_probs))
        confidence = 0.4 * cls_confidence + 0.6 * field_confidence
        if normalize_amount(entities.get("AMOUNT")) is None:
            confidence = min(confidence, _CAP_NO_AMOUNT)
        if "TRANSACTION_TYPE" not in entities:
            confidence = min(confidence, _CAP_NO_TRANSACTION_TYPE)
        confidence = round(confidence, 4)

    currency_raw = entities.get("CURRENCY")
    return {
        "isFinancial": is_financial,
        "confidence": confidence,
        "amount": normalize_amount(entities.get("AMOUNT")),
        "currency": _CURRENCY.get((currency_raw or "").lower(), currency_raw or "INR"),
        "merchant": entities.get("MERCHANT"),
        "date": entities.get("DATE"),
        "paymentMethod": entities.get("PAYMENT_METHOD"),
        "transactionType": entities.get("TRANSACTION_TYPE"),
        "accountRef": entities.get("ACCOUNT_REF"),
        "rawEntities": entities,
        "inferenceMs": inference_ms,
    }
