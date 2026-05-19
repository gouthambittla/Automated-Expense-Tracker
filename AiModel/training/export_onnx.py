"""
Export trained PyTorch model to ONNX with int8 quantization.
Output: model/sms_extractor.onnx  (full precision)
        model/sms_extractor_int8.onnx  (quantized, ~3x smaller)

Usage:
  python training/export_onnx.py
"""

import json
import torch
import numpy as np
from pathlib import Path
from transformers import DistilBertTokenizerFast

# Import model class from training script
import sys
sys.path.insert(0, str(Path(__file__).parent))
from train import SMSExtractorModel, NUM_NER_LABELS, MAX_LEN, LABEL2ID, ID2LABEL

CHECKPOINT = Path("model/checkpoints/best")
OUTPUT_DIR = Path("model")
ONNX_PATH = OUTPUT_DIR / "sms_extractor.onnx"
ONNX_INT8_PATH = OUTPUT_DIR / "sms_extractor_int8.onnx"


def export():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    print("Loading tokenizer and model...")
    tokenizer = DistilBertTokenizerFast.from_pretrained(CHECKPOINT)
    model = SMSExtractorModel(num_ner_labels=NUM_NER_LABELS)
    model.load_state_dict(torch.load(CHECKPOINT / "model.pt", map_location="cpu"))
    model.eval()

    # Dummy inputs for tracing
    dummy_text = ["INR 500 debited from account XX1234 at SWIGGY on 01-01-25"]
    encoding = tokenizer(
        dummy_text,
        max_length=MAX_LEN,
        padding="max_length",
        truncation=True,
        return_tensors="pt",
    )
    dummy_input_ids = encoding["input_ids"]
    dummy_attention_mask = encoding["attention_mask"]

    print(f"Exporting to ONNX: {ONNX_PATH}")
    torch.onnx.export(
        model,
        (dummy_input_ids, dummy_attention_mask),
        str(ONNX_PATH),
        input_names=["input_ids", "attention_mask"],
        output_names=["cls_logits", "ner_logits"],
        dynamic_axes={
            "input_ids": {0: "batch_size"},
            "attention_mask": {0: "batch_size"},
            "cls_logits": {0: "batch_size"},
            "ner_logits": {0: "batch_size"},
        },
        opset_version=14,
    )
    print(f"  Exported: {ONNX_PATH} ({ONNX_PATH.stat().st_size / 1024 / 1024:.1f} MB)")

    # int8 quantization
    print(f"Quantizing to int8: {ONNX_INT8_PATH}")
    try:
        from onnxruntime.quantization import quantize_dynamic, QuantType
        try:
            quantize_dynamic(
                str(ONNX_PATH),
                str(ONNX_INT8_PATH),
                weight_type=QuantType.QInt8,
            )
            print(f"  Quantized: {ONNX_INT8_PATH} ({ONNX_INT8_PATH.stat().st_size / 1024 / 1024:.1f} MB)")
        except Exception as e:
            # Shape inference / quantization can fail on some models or Windows environments.
            print("  Quantization failed, continuing with non-quantized ONNX model.")
            print(f"  Quantization error: {e}")
    except ImportError:
        print("  onnxruntime.quantization not available — skipping int8 export.")

    # Save label map next to model for inference server
    with open(OUTPUT_DIR / "label_map.json", "w") as f:
        json.dump({"id2label": ID2LABEL, "label2id": LABEL2ID}, f, indent=2)
    print("  Saved label_map.json")

    # Quick sanity check
    print("\nRunning sanity check with onnxruntime...")
    import onnxruntime as ort
    model_path = str(ONNX_INT8_PATH) if ONNX_INT8_PATH.exists() else str(ONNX_PATH)
    session = ort.InferenceSession(model_path, providers=["CPUExecutionProvider"])
    inputs = {
        "input_ids": dummy_input_ids.numpy(),
        "attention_mask": dummy_attention_mask.numpy(),
    }
    cls_logits, ner_logits = session.run(None, inputs)
    cls_pred = int(np.argmax(cls_logits, axis=-1)[0])
    print(f"  Dummy input classification: {'financial' if cls_pred == 1 else 'non_financial'}")
    print("  Sanity check passed.\n")
    print("Export complete.")


if __name__ == "__main__":
    export()
