"""
Multi-task DistilBERT Trainer
Task 1: Binary classification — is_financial (financial / not_financial)
Task 2: Token classification — NER (B-AMOUNT, B-MERCHANT, B-DATE, B-CURRENCY, B-PAYMENT_METHOD, B-TRANSACTION_TYPE, O)

Usage:
  python training/train.py
"""

import json
import os
import torch
import numpy as np
from pathlib import Path
from torch import nn
from torch.utils.data import Dataset, DataLoader
from transformers import (
    DistilBertTokenizerFast,
    DistilBertModel,
    get_linear_schedule_with_warmup,
)
from torch.optim import AdamW
from seqeval.metrics import classification_report as ner_report
from sklearn.metrics import classification_report as cls_report

# ── Config ────────────────────────────────────────────────────────────────────

MODEL_NAME = "distilbert-base-uncased"
MAX_LEN = 128
BATCH_SIZE = 16
EPOCHS = 3
LEARNING_RATE = 2e-5
LAMBDA_CLS = 0.4      # weight for classification loss
LAMBDA_NER = 0.6      # weight for NER loss
SAVE_DIR = Path("model/checkpoints")
FEEDBACK_FILE = Path("data/labeled/feedback.jsonl")   # written by data/export_feedback.py
FEEDBACK_OVERSAMPLE = 5   # real corrections are scarce next to thousands of synthetic rows
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")

NER_LABELS = [
    "O",
    "B-AMOUNT", "I-AMOUNT",
    "B-CURRENCY",
    "B-MERCHANT", "I-MERCHANT",
    "B-DATE", "I-DATE",
    "B-PAYMENT_METHOD", "I-PAYMENT_METHOD",
    "B-TRANSACTION_TYPE",
    "B-ACCOUNT_REF",
]
LABEL2ID = {l: i for i, l in enumerate(NER_LABELS)}
ID2LABEL = {i: l for l, i in LABEL2ID.items()}
NUM_NER_LABELS = len(NER_LABELS)

# ── Dataset ───────────────────────────────────────────────────────────────────

def load_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f]

def with_feedback(train_data, feedback_path=FEEDBACK_FILE, times=FEEDBACK_OVERSAMPLE):
    """Training rows plus user-feedback rows repeated `times` times, when the file exists."""
    path = Path(feedback_path)
    if not path.exists():
        return list(train_data), 0
    feedback = load_jsonl(path)
    return list(train_data) + feedback * times, len(feedback)


class SMSDataset(Dataset):
    def __init__(self, examples, tokenizer):
        self.examples = examples
        self.tokenizer = tokenizer

    def __len__(self):
        return len(self.examples)

    def __getitem__(self, idx):
        ex = self.examples[idx]
        words = ex["tokens"]
        word_labels = ex["ner_tags"]
        is_financial = int(ex["is_financial"])

        encoding = self.tokenizer(
            words,
            is_split_into_words=True,
            max_length=MAX_LEN,
            padding="max_length",
            truncation=True,
            return_tensors="pt",
        )

        # Align NER labels to subword tokens
        word_ids = encoding.word_ids(batch_index=0)
        aligned_labels = []
        prev_word_id = None
        for wid in word_ids:
            if wid is None:
                aligned_labels.append(-100)  # ignored in loss
            elif wid != prev_word_id:
                tag = word_labels[wid] if wid < len(word_labels) else "O"
                aligned_labels.append(LABEL2ID.get(tag, LABEL2ID["O"]))
            else:
                # Continuation subword: use I- label if B- was used, else O
                tag = word_labels[wid] if wid < len(word_labels) else "O"
                if tag.startswith("B-"):
                    aligned_labels.append(LABEL2ID.get("I-" + tag[2:], LABEL2ID["O"]))
                else:
                    aligned_labels.append(LABEL2ID.get(tag, LABEL2ID["O"]))
            prev_word_id = wid

        return {
            "input_ids": encoding["input_ids"].squeeze(0),
            "attention_mask": encoding["attention_mask"].squeeze(0),
            "ner_labels": torch.tensor(aligned_labels, dtype=torch.long),
            "cls_label": torch.tensor(is_financial, dtype=torch.long),
        }

def trim_collate(items):
    """Stack a batch, then cut padding past the longest message in it.

    Bank SMS average ~40 sub-word tokens against MAX_LEN=128, so this makes CPU
    training ~3x faster. Inference still accepts up to MAX_LEN tokens.
    """
    batch = {k: torch.stack([it[k] for it in items]) for k in items[0]}
    longest = int(batch["attention_mask"].sum(dim=1).max())
    for k in ("input_ids", "attention_mask", "ner_labels"):
        batch[k] = batch[k][:, :longest].contiguous()
    return batch


# ── Model ─────────────────────────────────────────────────────────────────────

class SMSExtractorModel(nn.Module):
    def __init__(self, num_ner_labels, num_cls_labels=2):
        super().__init__()
        self.distilbert = DistilBertModel.from_pretrained(MODEL_NAME)
        hidden = self.distilbert.config.hidden_size  # 768

        # Classification head: [CLS] token → financial/not_financial
        self.cls_head = nn.Sequential(
            nn.Linear(hidden, 128),
            nn.ReLU(),
            nn.Dropout(0.2),
            nn.Linear(128, num_cls_labels),
        )

        # NER head: every token → entity label
        self.ner_head = nn.Sequential(
            nn.Linear(hidden, 256),
            nn.ReLU(),
            nn.Dropout(0.2),
            nn.Linear(256, num_ner_labels),
        )

        self.cls_loss_fn = nn.CrossEntropyLoss()
        self.ner_loss_fn = nn.CrossEntropyLoss(ignore_index=-100)

    def forward(self, input_ids, attention_mask, ner_labels=None, cls_label=None):
        outputs = self.distilbert(input_ids=input_ids, attention_mask=attention_mask)
        sequence_output = outputs.last_hidden_state   # (B, L, H)
        cls_output = sequence_output[:, 0, :]         # (B, H)

        cls_logits = self.cls_head(cls_output)         # (B, 2)
        ner_logits = self.ner_head(sequence_output)    # (B, L, num_ner)

        loss = None
        if ner_labels is not None and cls_label is not None:
            cls_loss = self.cls_loss_fn(cls_logits, cls_label)
            ner_loss = self.ner_loss_fn(
                ner_logits.view(-1, NUM_NER_LABELS),
                ner_labels.view(-1),
            )
            loss = LAMBDA_CLS * cls_loss + LAMBDA_NER * ner_loss

        return {
            "loss": loss,
            "cls_logits": cls_logits,
            "ner_logits": ner_logits,
        }

# ── Training loop ─────────────────────────────────────────────────────────────

def train():
    print(f"Using device: {DEVICE}")
    # Leave two cores free so the machine stays usable while training on CPU
    try:
        import torch
        torch.set_num_threads(max(1, (os.cpu_count() or 4) - 2))
    except Exception:
        pass
    SAVE_DIR.mkdir(parents=True, exist_ok=True)

    tokenizer = DistilBertTokenizerFast.from_pretrained(MODEL_NAME)

    train_data = load_jsonl("data/labeled/train.jsonl")
    test_data = load_jsonl("data/labeled/test.jsonl")
    train_data, n_feedback = with_feedback(train_data)
    if n_feedback:
        print(f"Mixed in {n_feedback} feedback rows x{FEEDBACK_OVERSAMPLE} from {FEEDBACK_FILE}")
    print(f"Train: {len(train_data)} | Test: {len(test_data)}")

    train_dataset = SMSDataset(train_data, tokenizer)
    test_dataset = SMSDataset(test_data, tokenizer)

    train_loader = DataLoader(train_dataset, batch_size=BATCH_SIZE, shuffle=True, collate_fn=trim_collate)
    test_loader = DataLoader(test_dataset, batch_size=BATCH_SIZE, collate_fn=trim_collate)

    model = SMSExtractorModel(num_ner_labels=NUM_NER_LABELS).to(DEVICE)

    optimizer = AdamW(model.parameters(), lr=LEARNING_RATE, weight_decay=0.01)
    total_steps = len(train_loader) * EPOCHS
    scheduler = get_linear_schedule_with_warmup(
        optimizer,
        num_warmup_steps=int(0.1 * total_steps),
        num_training_steps=total_steps,
    )

    best_ner_f1 = 0.0

    for epoch in range(EPOCHS):
        model.train()
        total_loss = 0

        for batch_idx, batch in enumerate(train_loader):
            input_ids = batch["input_ids"].to(DEVICE)
            attention_mask = batch["attention_mask"].to(DEVICE)
            ner_labels = batch["ner_labels"].to(DEVICE)
            cls_label = batch["cls_label"].to(DEVICE)

            optimizer.zero_grad()
            out = model(input_ids, attention_mask, ner_labels, cls_label)
            loss = out["loss"]
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            scheduler.step()
            total_loss += loss.item()
            # Debug progress log every 50 batches
            if batch_idx % 50 == 0:
                print(f"Epoch {epoch+1} batch {batch_idx}/{len(train_loader)} - loss={loss.item():.4f}")
        avg_loss = total_loss / len(train_loader)
        print(f"\nEpoch {epoch+1}/{EPOCHS} | Loss: {avg_loss:.4f}")

        ner_f1 = evaluate(model, test_loader, tokenizer)

        if ner_f1 > best_ner_f1:
            best_ner_f1 = ner_f1
            checkpoint = SAVE_DIR / "best"
            checkpoint.mkdir(exist_ok=True)
            torch.save(model.state_dict(), checkpoint / "model.pt")
            tokenizer.save_pretrained(checkpoint)
            # Save label maps
            with open(checkpoint / "label_map.json", "w") as f:
                json.dump({"id2label": ID2LABEL, "label2id": LABEL2ID}, f, indent=2)
            print(f"  → Saved best model (NER F1: {best_ner_f1:.4f})")

    print(f"\nTraining complete. Best NER F1: {best_ner_f1:.4f}")

def evaluate(model, loader, tokenizer):
    model.eval()

    all_cls_preds, all_cls_true = [], []
    all_ner_preds, all_ner_true = [], []

    with torch.no_grad():
        for batch in loader:
            input_ids = batch["input_ids"].to(DEVICE)
            attention_mask = batch["attention_mask"].to(DEVICE)
            ner_labels = batch["ner_labels"]
            cls_label = batch["cls_label"]

            out = model(input_ids, attention_mask)
            cls_preds = torch.argmax(out["cls_logits"], dim=-1).cpu().numpy()
            ner_preds = torch.argmax(out["ner_logits"], dim=-1).cpu().numpy()

            all_cls_preds.extend(cls_preds.tolist())
            all_cls_true.extend(cls_label.numpy().tolist())

            # Collect NER predictions, skipping -100 padding positions
            for pred_seq, true_seq in zip(ner_preds, ner_labels.numpy()):
                pred_tags, true_tags = [], []
                for p, t in zip(pred_seq, true_seq):
                    if t == -100:
                        continue
                    pred_tags.append(ID2LABEL[p])
                    true_tags.append(ID2LABEL[t])
                all_ner_preds.append(pred_tags)
                all_ner_true.append(true_tags)

    print("\n── Classification Report ──")
    print(cls_report(all_cls_true, all_cls_preds, target_names=["non_financial", "financial"]))

    print("\n── NER Report ──")
    ner_summary = ner_report(all_ner_true, all_ner_preds, output_dict=True)
    print(ner_report(all_ner_true, all_ner_preds))

    return ner_summary.get("macro avg", {}).get("f1-score", 0.0)


if __name__ == "__main__":
    train()
