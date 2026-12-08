"""
ONNX inference for the on-device student model (model/student/sms_student.onnx).

Same output dict and confidence formula as the DistilBERT teacher (serve/inference.py):
both go through extract_result.build_result. This is the Python reference for the
phone's TypeScript runtime (Frontend src/sms/model/), checked by parity_fixtures.json.

Never logs SMS text.
"""

import json
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort

from extract_result import CONFIDENCE_THRESHOLD, build_result, softmax  # noqa: F401
from student_features import encode_text

STUDENT_DIR = Path(__file__).resolve().parent.parent / "model" / "student"


class StudentEngine:
    def __init__(self, model_dir: Path = STUDENT_DIR):
        model_dir = Path(model_dir)
        onnx_path = model_dir / "sms_student.onnx"
        if not onnx_path.exists():
            raise FileNotFoundError(
                f"No student model at {onnx_path}. Run training/train_student.py first."
            )
        with open(model_dir / "vocab.json", encoding="utf-8") as f:
            self.vocab = json.load(f)
        with open(model_dir / "char_vocab.json", encoding="utf-8") as f:
            self.char_vocab = json.load(f)
        with open(model_dir / "label_map.json", encoding="utf-8") as f:
            self.id2label = {int(k): v for k, v in json.load(f)["id2label"].items()}
        version_file = model_dir / "version.txt"
        self.version = version_file.read_text(encoding="utf-8").strip() if version_file.exists() else None
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        self.session = ort.InferenceSession(str(onnx_path), opts, providers=["CPUExecutionProvider"])

    def features(self, text: str) -> dict:
        return encode_text(text, self.vocab, self.char_vocab)

    def run(self, text: str):
        """Features, cls probabilities and per-word NER probabilities (one row per span)."""
        enc = self.features(text)
        if not enc["spans"]:
            # No words: nothing to classify, so don't run the model (a mean over zero states
            # is just the cls bias). Spec rule 6 in student_features.py.
            return enc, np.array([1.0, 0.0]), np.zeros((0, len(self.id2label)))
        feeds = {
            "word_ids": np.array([enc["word_ids"]], dtype=np.int64),
            "char_ids": np.array([enc["char_ids"]], dtype=np.int64),
            "mask": np.array([enc["mask"]], dtype=np.int64),
        }
        cls_logits, ner_logits = self.session.run(None, feeds)
        cls_probs = softmax(cls_logits[0].astype(np.float64))
        fed = softmax(ner_logits[0].astype(np.float64))

        # Words past MAX_WORDS were not fed in: they get "O" with probability 1.
        spans = enc["spans"]
        word_probs = np.zeros((len(spans), fed.shape[-1]))
        word_probs[:, 0] = 1.0
        n = min(len(spans), int(sum(enc["mask"])))
        word_probs[:n] = fed[:n]
        return enc, cls_probs, word_probs

    def extract(self, text: str) -> dict:
        """Same keys as SMSInferenceEngine.extract."""
        start = time.perf_counter()
        enc, cls_probs, word_probs = self.run(text)
        elapsed_ms = int((time.perf_counter() - start) * 1000)
        return build_result(text, enc["spans"], cls_probs, word_probs, self.id2label, elapsed_ms)


_engine: StudentEngine | None = None


def get_student_engine() -> StudentEngine:
    global _engine
    if _engine is None:
        _engine = StudentEngine()
    return _engine
