"""
ONNX inference engine — runs the trained SMS extractor model.
Used by the FastAPI server; can also be imported and tested directly.

Responsibilities:
  1. Load ONNX model once at startup
  2. Split the SMS into words exactly as training did (sms_tokens.word_spans)
  3. Run classification + NER in a single forward pass
  4. Give each word the tag of its first sub-word, then rebuild entities as
     slices of the original text (never joined WordPieces)
  5. Compute a confidence that reflects the extracted fields
  6. Return normalized extraction result
"""

import json
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from transformers import DistilBertTokenizerFast

from sms_tokens import word_spans
# build_result and the threshold live in extract_result so the student engine shares them;
# they are re-exported here for api.py, evaluate_formats.py and existing tests.
from extract_result import (  # noqa: F401
    CONFIDENCE_THRESHOLD,
    _CAP_NO_AMOUNT,
    _CAP_NO_TRANSACTION_TYPE,
    build_result,
    softmax as _softmax,
)

MODEL_DIR = Path(__file__).parent.parent / "model"
ONNX_MODEL = MODEL_DIR / "sms_extractor_int8.onnx"
ONNX_MODEL_FALLBACK = MODEL_DIR / "sms_extractor.onnx"
LABEL_MAP = MODEL_DIR / "label_map.json"
TOKENIZER_DIR = MODEL_DIR / "checkpoints" / "best"
MAX_LEN = 128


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
        self.session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])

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
        spans = word_spans(text)
        words = [w for w, _, _ in spans] or [""]
        encoding = self.tokenizer(
            words,
            is_split_into_words=True,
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
        cls_probs = _softmax(cls_logits)[0]
        token_probs = _softmax(ner_logits[0])

        # Each word takes the prediction of its first sub-word (as in training).
        # Words cut off by MAX_LEN get "O".
        word_probs = np.zeros((len(spans), token_probs.shape[-1]))
        word_probs[:, 0] = 1.0
        seen = set()
        for tok_idx, wid in enumerate(encoding.word_ids(batch_index=0)):
            if wid is not None and wid < len(spans) and wid not in seen:
                seen.add(wid)
                word_probs[wid] = token_probs[tok_idx]

        elapsed_ms = int((time.perf_counter() - start) * 1000)
        return build_result(text, spans, cls_probs, word_probs, self.id2label, elapsed_ms)


# Singleton — loaded once when module is imported
_engine: SMSInferenceEngine | None = None


def get_engine() -> SMSInferenceEngine:
    global _engine
    if _engine is None:
        _engine = SMSInferenceEngine()
    return _engine
