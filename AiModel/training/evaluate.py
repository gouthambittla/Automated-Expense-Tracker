"""
Evaluate trained model on the test set.
Reports classification F1 and per-entity NER F1.

Usage:
  python training/evaluate.py
"""

import json
import torch
import numpy as np
from pathlib import Path
from torch.utils.data import DataLoader
from transformers import DistilBertTokenizerFast
from seqeval.metrics import classification_report as ner_report, f1_score as ner_f1
from sklearn.metrics import classification_report as cls_report

import sys
sys.path.insert(0, str(Path(__file__).parent))
from train import SMSDataset, SMSExtractorModel, NUM_NER_LABELS, ID2LABEL, DEVICE, BATCH_SIZE

CHECKPOINT = Path("model/checkpoints/best")


def load_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f]


def main():
    print(f"Device: {DEVICE}")
    tokenizer = DistilBertTokenizerFast.from_pretrained(CHECKPOINT)

    test_data = load_jsonl("data/labeled/test.jsonl")
    test_dataset = SMSDataset(test_data, tokenizer)
    test_loader = DataLoader(test_dataset, batch_size=BATCH_SIZE)

    model = SMSExtractorModel(num_ner_labels=NUM_NER_LABELS)
    model.load_state_dict(torch.load(CHECKPOINT / "model.pt", map_location=DEVICE))
    model.to(DEVICE)
    model.eval()

    all_cls_preds, all_cls_true = [], []
    all_ner_preds, all_ner_true = [], []

    with torch.no_grad():
        for batch in test_loader:
            input_ids = batch["input_ids"].to(DEVICE)
            attention_mask = batch["attention_mask"].to(DEVICE)

            out = model(input_ids, attention_mask)
            cls_preds = torch.argmax(out["cls_logits"], dim=-1).cpu().numpy()
            ner_preds = torch.argmax(out["ner_logits"], dim=-1).cpu().numpy()

            all_cls_preds.extend(cls_preds.tolist())
            all_cls_true.extend(batch["cls_label"].numpy().tolist())

            for pred_seq, true_seq in zip(ner_preds, batch["ner_labels"].numpy()):
                pred_tags, true_tags = [], []
                for p, t in zip(pred_seq, true_seq):
                    if t == -100:
                        continue
                    pred_tags.append(ID2LABEL[p])
                    true_tags.append(ID2LABEL[t])
                all_ner_preds.append(pred_tags)
                all_ner_true.append(true_tags)

    print("=" * 60)
    print("CLASSIFICATION REPORT (financial vs non_financial)")
    print("=" * 60)
    print(cls_report(all_cls_true, all_cls_preds, target_names=["non_financial", "financial"]))

    print("=" * 60)
    print("NER REPORT (entity-level F1)")
    print("=" * 60)
    print(ner_report(all_ner_true, all_ner_preds))

    macro_f1 = ner_f1(all_ner_true, all_ner_preds, average="macro")
    print(f"Overall NER Macro F1: {macro_f1:.4f}")

    if macro_f1 < 0.90:
        print("\nWARNING: NER F1 below 0.90 — consider adding more training data or tuning hyperparameters.")
    else:
        print("\nModel meets quality threshold (NER F1 >= 0.90).")


if __name__ == "__main__":
    main()
