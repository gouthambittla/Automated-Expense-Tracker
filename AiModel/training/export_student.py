"""
Export the trained student (model/student/checkpoint.pt) to ONNX for the phone.

Writes to model/student/:
  sms_student.onnx      the shipped model (int8 or fp32, see --precision)
  vocab.json            word key -> id      (serve/student_features.py rule 3)
  char_vocab.json       char -> id          (rule 4)
  label_map.json        same format and order as model/label_map.json
  version.txt           e.g. student-2026-12-07-1
and both candidates to model/student/build/ (gitignored) for comparison.

ONNX graph:
  inputs   word_ids int64 [1, N], char_ids int64 [1, N, 16], mask int64 [1, N]   (N dynamic)
  outputs  cls_logits float32 [1, 2], ner_logits float32 [1, N, 12]

Usage (from AiModel/):
  python training/export_student.py                    # precision from --precision (default fp32)
  python training/export_student.py --precision int8
"""

import argparse
import datetime
import json
import shutil
import sys
from pathlib import Path

import numpy as np
import torch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "serve"))
sys.path.insert(0, str(ROOT / "training"))

from student_features import MAX_CHARS, build_char_vocab, encode_text  # noqa: E402
from train_student import CHECKPOINT, STUDENT_DIR, make_model  # noqa: E402

BUILD_DIR = STUDENT_DIR / "build"
FP32_PATH = BUILD_DIR / "sms_student_fp32.onnx"
INT8_PATH = BUILD_DIR / "sms_student_int8.onnx"
SHIPPED = STUDENT_DIR / "sms_student.onnx"
INPUT_NAMES = ["word_ids", "char_ids", "mask"]
OUTPUT_NAMES = ["cls_logits", "ner_logits"]

# Synthetic probes only (no real SMS), used to check ONNX against PyTorch.
_PROBES = [
    "Rs.1,250.50 debited from A/c XX1234 on 02-Dec-25 to swiggy@icici via UPI",
    "Your OTP for login is 482910. Do not share it.",
    "INR 52000 credited to your a/c xx909 by NEFT from ACME CORP",
    "Spent Rs 99 on Card *4321 at AMAZON on 03/12/25",
    "",
]


def load_checkpoint(path=CHECKPOINT):
    ckpt = torch.load(path, map_location="cpu", weights_only=False)
    model = make_model(len(ckpt["vocab"]), len(ckpt["char_vocab"]))
    model.load_state_dict(ckpt["state_dict"])
    model.eval()
    return model, ckpt


def _inputs(text, vocab, char_vocab):
    enc = encode_text(text, vocab, char_vocab)
    return {
        "word_ids": np.array([enc["word_ids"]], dtype=np.int64),
        "char_ids": np.array([enc["char_ids"]], dtype=np.int64),
        "mask": np.array([enc["mask"]], dtype=np.int64),
    }


def _export_fp32(model, vocab, char_vocab):
    dummy = _inputs(_PROBES[0], vocab, char_vocab)
    torch.onnx.export(
        model,
        tuple(torch.from_numpy(dummy[k]) for k in INPUT_NAMES),
        str(FP32_PATH),
        input_names=INPUT_NAMES,
        output_names=OUTPUT_NAMES,
        dynamic_axes={
            "word_ids": {1: "words"},
            "char_ids": {1: "words"},
            "mask": {1: "words"},
            "ner_logits": {1: "words"},
        },
        opset_version=17,
        dynamo=False,
    )


def _check_against_torch(onnx_path, model, vocab, char_vocab, atol):
    import onnxruntime as ort

    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    worst = 0.0
    for text in _PROBES:
        feeds = _inputs(text, vocab, char_vocab)
        cls_o, ner_o = sess.run(None, feeds)
        with torch.no_grad():
            cls_t, ner_t = model(*(torch.from_numpy(feeds[k]) for k in INPUT_NAMES))
        worst = max(worst, float(np.abs(cls_o - cls_t.numpy()).max()), float(np.abs(ner_o - ner_t.numpy()).max()))
    print(f"  {onnx_path.name}: max |onnx - torch| logit diff = {worst:.2e}")
    if worst > atol:
        raise AssertionError(f"{onnx_path.name} drifts from PyTorch by {worst} (> {atol})")
    return worst


def _quantize():
    from onnxruntime.quantization import QuantType, quantize_dynamic

    quantize_dynamic(str(FP32_PATH), str(INT8_PATH), weight_type=QuantType.QInt8)


def _op_types(path):
    import onnx

    graph = onnx.load(str(path)).graph
    return sorted({f"{n.domain + '::' if n.domain else ''}{n.op_type}" for n in graph.node})


def default_version():
    return f"student-{datetime.date.today().isoformat()}-1"


def export(version=None, precision="fp32"):
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    model, ckpt = load_checkpoint()
    vocab, char_vocab = ckpt["vocab"], ckpt["char_vocab"]
    assert char_vocab == build_char_vocab(), "checkpoint char vocab differs from student_features"
    assert MAX_CHARS == 16

    print(f"Exporting fp32 -> {FP32_PATH.relative_to(ROOT)}")
    _export_fp32(model, vocab, char_vocab)
    _check_against_torch(FP32_PATH, model, vocab, char_vocab, atol=1e-4)
    print(f"  size {FP32_PATH.stat().st_size / 1024 / 1024:.2f} MB, ops: {', '.join(_op_types(FP32_PATH))}")

    int8_ok = False
    try:
        _quantize()
        diff = _check_against_torch(INT8_PATH, model, vocab, char_vocab, atol=float("inf"))
        print(f"  size {INT8_PATH.stat().st_size / 1024 / 1024:.2f} MB, ops: {', '.join(_op_types(INT8_PATH))}")
        int8_ok = True
        print(f"  int8 max logit diff vs fp32 torch: {diff:.3f}")
    except Exception as e:  # LSTM quantization is not supported everywhere
        print(f"  int8 quantization failed, keeping fp32: {e}")

    chosen = INT8_PATH if (precision == "int8" and int8_ok) else FP32_PATH
    shutil.copyfile(chosen, SHIPPED)

    with open(STUDENT_DIR / "vocab.json", "w", encoding="utf-8") as f:
        json.dump(vocab, f, ensure_ascii=False, indent=0)
    with open(STUDENT_DIR / "char_vocab.json", "w", encoding="utf-8") as f:
        json.dump(char_vocab, f, ensure_ascii=False, indent=0)
    id2label = {str(k): v for k, v in sorted(ckpt["id2label"].items())}
    with open(STUDENT_DIR / "label_map.json", "w", encoding="utf-8") as f:
        json.dump({"id2label": id2label, "label2id": {v: int(k) for k, v in id2label.items()}}, f, indent=2)
    version = version or default_version()
    (STUDENT_DIR / "version.txt").write_text(version + "\n", encoding="utf-8")

    print(f"Shipped {SHIPPED.relative_to(ROOT)} ({'int8' if chosen == INT8_PATH else 'fp32'}, "
          f"{SHIPPED.stat().st_size / 1024 / 1024:.2f} MB), version {version}")
    return SHIPPED


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--version", default=None)
    p.add_argument("--precision", choices=["fp32", "int8"], default="fp32")
    a = p.parse_args()
    export(version=a.version, precision=a.precision)
