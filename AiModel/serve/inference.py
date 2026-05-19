"""
ONNX inference engine — runs the trained SMS extractor model.
Used by the FastAPI server; can also be imported and tested directly.

Responsibilities:
  1. Load ONNX model once at startup
  2. Tokenize raw SMS text
  3. Run classification + NER in a single forward pass
  4. Decode BIO tags into structured entity spans
  5. Compute confidence score
  6. Return normalized extraction result
"""

import json
import re
import time
import numpy as np
import onnxruntime as ort
from pathlib import Path
from transformers import DistilBertTokenizerFast

MODEL_DIR = Path(__file__).parent.parent / "model"
ONNX_MODEL = MODEL_DIR / "sms_extractor_int8.onnx"
ONNX_MODEL_FALLBACK = MODEL_DIR / "sms_extractor.onnx"
LABEL_MAP = MODEL_DIR / "label_map.json"
TOKENIZER_DIR = MODEL_DIR / "checkpoints" / "best"
MAX_LEN = 128
CONFIDENCE_THRESHOLD = 0.85


class SMSInferenceEngine:
    def __init__(self):
        model_path = ONNX_MODEL if ONNX_MODEL.exists() else ONNX_MODEL_FALLBACK
        if not model_path.exists():
            raise FileNotFoundError(
                f"No ONNX model found at {model_path}. "
                "Run training/train.py then training/export_onnx.py first."
            )

        with open(LABEL_MAP) as f:
            maps = json.load(f)
        self.id2label = {int(k): v for k, v in maps["id2label"].items()}

        self.tokenizer = DistilBertTokenizerFast.from_pretrained(str(TOKENIZER_DIR))
        self.session = ort.InferenceSession(
            str(model_path),
            providers=["CPUExecutionProvider"],
        )

    def _softmax(self, logits):
        exp = np.exp(logits - np.max(logits, axis=-1, keepdims=True))
        return exp / exp.sum(axis=-1, keepdims=True)

    def _decode_bio(self, tokens, tag_ids):
        """Convert BIO tag sequence to entity spans."""
        entities = {}  # label → list of spans
        current_label = None
        current_tokens = []

        for token, tag_id in zip(tokens, tag_ids):
            tag = self.id2label.get(tag_id, "O")
            if tag == "O":
                if current_label:
                    entities.setdefault(current_label, []).append(" ".join(current_tokens))
                    current_label = None
                    current_tokens = []
            elif tag.startswith("B-"):
                if current_label:
                    entities.setdefault(current_label, []).append(" ".join(current_tokens))
                current_label = tag[2:]
                current_tokens = [token]
            elif tag.startswith("I-") and current_label == tag[2:]:
                current_tokens.append(token)
            else:
                if current_label:
                    entities.setdefault(current_label, []).append(" ".join(current_tokens))
                current_label = None
                current_tokens = []

        if current_label:
            entities.setdefault(current_label, []).append(" ".join(current_tokens))

        # Return first occurrence of each entity type
        return {k: v[0] for k, v in entities.items() if v}

    def _parse_amount(self, raw):
        """Strip currency symbols and commas, return float or None."""
        if not raw:
            return None
        cleaned = re.sub(r"[₹Rs.,\s]", "", raw)
        try:
            return float(cleaned)
        except ValueError:
            return None

    def extract(self, text: str) -> dict:
        """
        Main entry point.
        Returns:
          {
            isFinancial: bool,
            confidence: float,
            amount: float | None,
            currency: str | None,
            merchant: str | None,
            date: str | None,
            paymentMethod: str | None,
            transactionType: str | None,
            accountRef: str | None,
            rawEntities: dict,
            inferenceMs: int,
          }
        """
        start = time.perf_counter()

        encoding = self.tokenizer(
            text,
            max_length=MAX_LEN,
            padding="max_length",
            truncation=True,
            return_tensors="np",
        )

        inputs = {
            "input_ids": encoding["input_ids"].astype(np.int64),
            "attention_mask": encoding["attention_mask"].astype(np.int64),
        }

        cls_logits, ner_logits = self.session.run(None, inputs)

        # Classification
        cls_probs = self._softmax(cls_logits)[0]
        is_financial = bool(np.argmax(cls_probs) == 1)
        cls_confidence = float(cls_probs[1]) if is_financial else float(cls_probs[0])

        # NER — only useful if financial
        entities = {}
        ner_confidence = 1.0
        if is_financial:
            token_ids = encoding["input_ids"][0]
            tokens = self.tokenizer.convert_ids_to_tokens(token_ids)
            attention = encoding["attention_mask"][0]
            tag_ids = np.argmax(ner_logits[0], axis=-1)
            ner_probs = self._softmax(ner_logits[0])

            # Collect per-token confidence for non-padding positions
            active = [i for i, m in enumerate(attention) if m == 1]
            active_probs = [float(np.max(ner_probs[i])) for i in active]
            ner_confidence = float(np.mean(active_probs)) if active_probs else 0.0

            active_tokens = [tokens[i] for i in active]
            active_tags = [int(tag_ids[i]) for i in active]
            entities = self._decode_bio(active_tokens, active_tags)

        # Combined confidence
        confidence = round(cls_confidence * 0.4 + ner_confidence * 0.6, 4) if is_financial else cls_confidence

        elapsed_ms = int((time.perf_counter() - start) * 1000)

        return {
            "isFinancial": is_financial,
            "confidence": confidence,
            "amount": self._parse_amount(entities.get("AMOUNT")),
            "currency": entities.get("CURRENCY", "INR"),
            "merchant": entities.get("MERCHANT"),
            "date": entities.get("DATE"),
            "paymentMethod": entities.get("PAYMENT_METHOD"),
            "transactionType": entities.get("TRANSACTION_TYPE"),
            "accountRef": entities.get("ACCOUNT_REF"),
            "rawEntities": entities,
            "inferenceMs": elapsed_ms,
        }


# Singleton — loaded once when module is imported
_engine: SMSInferenceEngine | None = None

def get_engine() -> SMSInferenceEngine:
    global _engine
    if _engine is None:
        _engine = SMSInferenceEngine()
    return _engine
