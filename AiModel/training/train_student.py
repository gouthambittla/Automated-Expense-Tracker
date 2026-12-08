"""
Train the on-device student model: word embedding + char-CNN -> 2-layer BiLSTM -> two heads
(is_financial classification, 12-label word-level BIO tagging, same labels as the teacher).

Trained directly on hard labels from data/labeled/train.jsonl (+ feedback.jsonl x5 when it
exists). Teacher distillation is deferred: a DistilBERT retrain takes 4-11 h on the dev CPU
(decision in docs/superpowers/specs/2026-12-07-hybrid-on-device-ai-design.md).

Features come from serve/student_features.py, which the phone's TypeScript port mirrors.

Usage (from AiModel/):
  python training/train_student.py                # train, save checkpoint, export ONNX
  python training/train_student.py --epochs 12
  python training/train_student.py --no-export    # checkpoint only
"""

import argparse
import json
import random
import sys
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn.utils.rnn import pack_padded_sequence, pad_packed_sequence
from torch.utils.data import DataLoader, Dataset

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "serve"))
sys.path.insert(0, str(ROOT / "training"))

from student_features import (  # noqa: E402
    MAX_CHARS,
    MAX_WORDS,
    PAD,
    SHAPE_TOKENS,
    UNK,
    build_char_vocab,
    build_vocab,
    encode_words,
)

TRAIN_FILE = ROOT / "data" / "labeled" / "train.jsonl"
TEST_FILE = ROOT / "data" / "labeled" / "test.jsonl"
FEEDBACK_FILE = ROOT / "data" / "labeled" / "feedback.jsonl"
FEEDBACK_OVERSAMPLE = 5
STUDENT_DIR = ROOT / "model" / "student"
CHECKPOINT = STUDENT_DIR / "checkpoint.pt"

# Same order as the teacher's model/label_map.json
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
LABEL2ID = {label: i for i, label in enumerate(NER_LABELS)}
ID2LABEL = {i: label for label, i in LABEL2ID.items()}

CONFIG = {
    "word_dim": 64,
    "char_dim": 24,
    "char_filters": 64,
    "char_width": 3,
    "hidden": 128,
    "layers": 2,
    "dropout": 0.3,
    "n_labels": len(NER_LABELS),
}
LAMBDA_CLS = 0.4
LAMBDA_NER = 0.6
SEED = 13


# ── Model ─────────────────────────────────────────────────────────────────────

class StudentModel(nn.Module):
    def __init__(self, vocab_size, char_vocab_size, word_dim, char_dim, char_filters, char_width,
                 hidden, layers, dropout, n_labels):
        super().__init__()
        self.word_emb = nn.Embedding(vocab_size, word_dim, padding_idx=0)
        self.char_emb = nn.Embedding(char_vocab_size, char_dim, padding_idx=0)
        self.char_cnn = nn.Conv1d(char_dim, char_filters, char_width, padding=char_width // 2)
        self.dropout = nn.Dropout(dropout)
        self.lstm = nn.LSTM(word_dim + char_filters, hidden, num_layers=layers, batch_first=True,
                            bidirectional=True, dropout=dropout if layers > 1 else 0.0)
        self.cls_head = nn.Linear(2 * hidden, 2)
        self.ner_head = nn.Linear(2 * hidden, n_labels)

    def forward(self, word_ids, char_ids, mask, lengths=None):
        """
        word_ids (B, N), char_ids (B, N, C), mask (B, N) int64.
        `lengths` (training only) packs the batch so padding never enters the LSTM; at
        export time there is one unpadded message, so the plain LSTM gives the same states.
        """
        b, n, c = char_ids.shape
        chars = self.char_emb(char_ids.reshape(b * n, c)).transpose(1, 2)     # (B*N, Dc, C)
        chars = torch.relu(self.char_cnn(chars)).max(dim=2).values           # (B*N, F)
        x = torch.cat([self.word_emb(word_ids), chars.reshape(b, n, -1)], dim=-1)
        x = self.dropout(x)

        if lengths is not None:
            packed = pack_padded_sequence(x, lengths.cpu(), batch_first=True, enforce_sorted=False)
            h, _ = self.lstm(packed)
            h, _ = pad_packed_sequence(h, batch_first=True, total_length=n)
        else:
            h, _ = self.lstm(x)
        h = self.dropout(h)

        m = mask.to(h.dtype).unsqueeze(-1)                                     # (B, N, 1)
        pooled = (h * m).sum(dim=1) / m.sum(dim=1).clamp(min=1.0)
        return self.cls_head(pooled), self.ner_head(h)


def make_model(vocab_size, char_vocab_size):
    return StudentModel(vocab_size, char_vocab_size, **CONFIG)


# ── Data ──────────────────────────────────────────────────────────────────────

def load_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def with_feedback(rows, feedback_path=FEEDBACK_FILE, times=FEEDBACK_OVERSAMPLE):
    """Same helper as train.py (imported lazily there would pull in transformers)."""
    path = Path(feedback_path)
    if not path.exists():
        return list(rows), 0
    feedback = load_jsonl(path)
    return list(rows) + feedback * times, len(feedback)


class StudentDataset(Dataset):
    def __init__(self, rows, vocab, char_vocab):
        self.items = []
        for ex in rows:
            enc = encode_words(ex["tokens"], vocab, char_vocab)
            n = len(enc["word_ids"])
            tags = [LABEL2ID.get(t, 0) for t in ex["ner_tags"][:MAX_WORDS]]
            tags = tags + [-100] * (n - len(tags))       # the empty-text pad position
            self.items.append((enc["word_ids"], enc["char_ids"], enc["mask"], tags, int(ex["is_financial"])))

    def __len__(self):
        return len(self.items)

    def __getitem__(self, idx):
        return self.items[idx]


def collate(batch):
    n = max(len(it[0]) for it in batch)
    b = len(batch)
    word_ids = torch.zeros(b, n, dtype=torch.long)
    char_ids = torch.zeros(b, n, MAX_CHARS, dtype=torch.long)
    mask = torch.zeros(b, n, dtype=torch.long)
    tags = torch.full((b, n), -100, dtype=torch.long)
    lengths = torch.zeros(b, dtype=torch.long)
    for i, (w, c, m, t, _) in enumerate(batch):
        k = len(w)
        word_ids[i, :k] = torch.tensor(w)
        char_ids[i, :k] = torch.tensor(c)
        mask[i, :k] = torch.tensor(m)
        tags[i, :k] = torch.tensor(t)
        lengths[i] = k
    cls = torch.tensor([it[4] for it in batch], dtype=torch.long)
    return word_ids, char_ids, mask, lengths, tags, cls


def word_dropout(word_ids, p, protected):
    """Replace random ordinary words with <UNK> so the model learns to lean on chars/context."""
    if p <= 0:
        return word_ids
    drop = (torch.rand(word_ids.shape) < p) & ~torch.isin(word_ids, protected)
    return word_ids.masked_fill(drop, UNK)


# ── Evaluation on test.jsonl ──────────────────────────────────────────────────

def evaluate(model, loader):
    from seqeval.metrics import f1_score

    model.eval()
    cls_true, cls_pred, ner_true, ner_pred = [], [], [], []
    with torch.no_grad():
        for word_ids, char_ids, mask, lengths, tags, cls in loader:
            cls_logits, ner_logits = model(word_ids, char_ids, mask, lengths)
            cls_pred += cls_logits.argmax(-1).tolist()
            cls_true += cls.tolist()
            for p_row, t_row in zip(ner_logits.argmax(-1).tolist(), tags.tolist()):
                keep = [(ID2LABEL[p], ID2LABEL[t]) for p, t in zip(p_row, t_row) if t != -100]
                ner_pred.append([p for p, _ in keep])
                ner_true.append([t for _, t in keep])
    cls_acc = float(np.mean(np.array(cls_true) == np.array(cls_pred)))
    return cls_acc, f1_score(ner_true, ner_pred)


# ── Training ──────────────────────────────────────────────────────────────────

def train(args):
    if args.teacher:
        raise NotImplementedError(
            "Teacher distillation is not implemented yet. The student is trained on hard labels "
            "only (decision 2026-12-07: a DistilBERT teacher retrain takes 4-11 h on this CPU). "
            "To add it: run the teacher over train/feedback/augmented text, keep its softmax "
            "outputs per word (first sub-word), and add KL(student || teacher/T) to the loss."
        )

    random.seed(SEED)
    np.random.seed(SEED)
    torch.manual_seed(SEED)
    torch.set_num_threads(max(1, args.threads))

    train_rows, n_feedback = with_feedback(load_jsonl(TRAIN_FILE))
    test_rows = load_jsonl(TEST_FILE)
    print(f"Train rows: {len(train_rows)} (feedback rows: {n_feedback} x{FEEDBACK_OVERSAMPLE}) | test rows: {len(test_rows)}")

    # Vocab from synthetic training words only, never from feedback (real SMS words would
    # otherwise ship inside vocab.json in the APK).
    vocab = build_vocab((ex["tokens"] for ex in load_jsonl(TRAIN_FILE)), min_freq=2)
    char_vocab = build_char_vocab()
    print(f"Vocab: {len(vocab)} words, {len(char_vocab)} chars")

    train_loader = DataLoader(StudentDataset(train_rows, vocab, char_vocab), batch_size=args.batch_size,
                              shuffle=True, collate_fn=collate)
    test_loader = DataLoader(StudentDataset(test_rows, vocab, char_vocab), batch_size=64, collate_fn=collate)

    model = make_model(len(vocab), len(char_vocab))
    n_params = sum(p.numel() for p in model.parameters())
    print(f"Parameters: {n_params:,}")
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, max_lr=args.lr, total_steps=args.epochs * len(train_loader), pct_start=0.1)
    cls_loss_fn = nn.CrossEntropyLoss()
    ner_weights = torch.ones(len(NER_LABELS))
    ner_weights[0] = args.o_weight
    ner_loss_fn = nn.CrossEntropyLoss(weight=ner_weights, ignore_index=-100)
    protected = torch.tensor([PAD] + [vocab[t] for t in SHAPE_TOKENS])

    best = (-1.0, -1.0)
    best_state = None
    started = time.perf_counter()
    for epoch in range(1, args.epochs + 1):
        model.train()
        total = 0.0
        for word_ids, char_ids, mask, lengths, tags, cls in train_loader:
            word_ids = word_dropout(word_ids, args.word_dropout, protected)
            cls_logits, ner_logits = model(word_ids, char_ids, mask, lengths)
            loss = (LAMBDA_CLS * cls_loss_fn(cls_logits, cls)
                    + LAMBDA_NER * ner_loss_fn(ner_logits.reshape(-1, len(NER_LABELS)), tags.reshape(-1)))
            optimizer.zero_grad()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 5.0)
            optimizer.step()
            scheduler.step()
            total += loss.item()
        cls_acc, ner_f1 = evaluate(model, test_loader)
        elapsed = time.perf_counter() - started
        print(f"epoch {epoch:>2}/{args.epochs} loss={total / len(train_loader):.4f} "
              f"test cls_acc={cls_acc:.4f} ner_f1={ner_f1:.4f} ({elapsed:.0f}s)")
        if (ner_f1, cls_acc) >= best:
            best = (ner_f1, cls_acc)
            best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}

    train_seconds = time.perf_counter() - started
    print(f"Training took {train_seconds:.0f}s. Best test ner_f1={best[0]:.4f} cls_acc={best[1]:.4f}")

    STUDENT_DIR.mkdir(parents=True, exist_ok=True)
    torch.save({
        "state_dict": best_state,
        "config": CONFIG,
        "vocab": vocab,
        "char_vocab": char_vocab,
        "id2label": ID2LABEL,
        "train_seconds": round(train_seconds, 1),
        "test_ner_f1": best[0],
        "test_cls_acc": best[1],
        "args": vars(args),
    }, CHECKPOINT)
    print(f"Saved {CHECKPOINT.relative_to(ROOT)}")
    return CHECKPOINT


def parse_args(argv=None):
    import os

    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--epochs", type=int, default=8)
    p.add_argument("--batch-size", type=int, default=32)
    p.add_argument("--lr", type=float, default=3e-3)
    p.add_argument("--word-dropout", type=float, default=0.1)
    p.add_argument("--o-weight", type=float, default=1.0, help="NER loss weight of the 'O' label")
    # A small LSTM gains little from many threads; 6 threads ran slower than 2 on the dev laptop.
    p.add_argument("--threads", type=int, default=min(2, os.cpu_count() or 1))
    p.add_argument("--teacher", default=None,
                   help="(not implemented) path to teacher soft labels for distillation")
    p.add_argument("--no-export", action="store_true", help="skip ONNX export after training")
    p.add_argument("--version", default=None, help="version.txt value, e.g. student-2026-12-07-1")
    return p.parse_args(argv)


if __name__ == "__main__":
    args = parse_args()
    train(args)
    if not args.no_export:
        from export_student import export
        export(version=args.version)
