"""The synthetic data must label every field the model is expected to extract."""

import random
from collections import Counter

import pytest

import generate_synthetic as gen
from sms_tokens import group_entities, normalize_amount, word_spans


@pytest.fixture(scope="module")
def dataset():
    random.seed(7)
    train, test = gen.generate_dataset(n_financial=600, n_non_financial=200)
    return train + test


def entity_labels(example):
    return {t[2:] for t in example["ner_tags"] if t != "O"}


def test_tokens_are_the_shared_word_split(dataset):
    for ex in dataset:
        assert ex["tokens"] == [w for w, _, _ in word_spans(ex["text"])]
        assert len(ex["tokens"]) == len(ex["ner_tags"])


def test_every_financial_example_labels_amount_and_transaction_type(dataset):
    financial = [ex for ex in dataset if ex["is_financial"]]
    assert financial
    for ex in financial:
        labels = entity_labels(ex)
        assert "AMOUNT" in labels, ex["text"]
        assert "TRANSACTION_TYPE" in labels, ex["text"]


def test_every_label_in_the_label_map_is_trained(dataset):
    counts = Counter(label for ex in dataset for label in entity_labels(ex))
    for label in ["AMOUNT", "CURRENCY", "MERCHANT", "DATE", "PAYMENT_METHOD", "TRANSACTION_TYPE", "ACCOUNT_REF"]:
        assert counts[label] > 0, label
    # Most financial SMS carry a masked account or card number.
    financial = sum(1 for ex in dataset if ex["is_financial"])
    assert counts["ACCOUNT_REF"] / financial > 0.5


def test_only_single_token_tags_exist_for_labels_without_an_i_tag(dataset):
    for ex in dataset:
        assert "I-TRANSACTION_TYPE" not in ex["ner_tags"]
        assert "I-ACCOUNT_REF" not in ex["ner_tags"]
        assert "I-CURRENCY" not in ex["ner_tags"]


def test_non_financial_examples_have_no_entities_and_include_hard_negatives(dataset):
    negatives = [ex for ex in dataset if not ex["is_financial"]]
    assert all(set(ex["ner_tags"]) == {"O"} for ex in negatives)
    # OTPs / promos / autopay notices that mention money must be in the negative set.
    assert any("OTP" in ex["text"] and ("Rs" in ex["text"] or "INR" in ex["text"]) for ex in negatives)
    assert any("will be debited" in ex["text"] for ex in negatives)


NEW_BANK_GENERATORS = [
    gen.gen_hdfc_upi_sent, gen.gen_hdfc_credit, gen.gen_hdfc_card_spend,
    gen.gen_axis_upi_debit, gen.gen_axis_credit, gen.gen_axis_card_spend,
    gen.gen_kotak_upi_sent, gen.gen_kotak_upi_received, gen.gen_kotak_account_debit,
    gen.gen_kotak_account_credit, gen.gen_kotak_card_spend,
    gen.gen_paytm_wallet, gen.gen_paytm_upi, gen.gen_paytm_received,
    gen.gen_amazon_pay_balance, gen.gen_amazon_pay_upi, gen.gen_amazon_pay_refund,
]


@pytest.mark.parametrize("generator", NEW_BANK_GENERATORS, ids=lambda g: g.__name__)
def test_new_bank_templates_label_a_parseable_amount_and_type(generator):
    random.seed(11)
    for _ in range(40):
        ex = generator()
        assert ex["is_financial"] is True
        assert ex["tokens"] == [w for w, _, _ in word_spans(ex["text"])]
        spans = word_spans(ex["text"])
        fields = group_entities(ex["text"], spans, ex["ner_tags"])
        assert normalize_amount(fields.get("AMOUNT")) is not None, ex["text"]
        assert "TRANSACTION_TYPE" in fields
        assert "MERCHANT" in fields
        # the labelled amount is the transaction, not a balance or limit printed later
        assert ex["ner_tags"].count("B-AMOUNT") == 1


def test_new_banks_and_wallets_are_in_the_dataset(dataset):
    financial = [ex["text"] for ex in dataset if ex["is_financial"]]
    for marker in ["Kotak", "HDFC Bank", "Axis Bank", "Paytm", "Amazon Pay"]:
        assert sum(marker in t for t in financial) >= 10, marker
    # each Kotak alert kind is represented
    assert any(t.startswith("Sent Rs.") and "Kotak" in t for t in financial)
    assert any(t.startswith("Received Rs.") and "Kotak" in t for t in financial)
    assert any("Kotak Credit Card" in t for t in financial)
    assert any("is debited from Kotak" in t for t in financial)


def test_new_bank_hard_negatives_exist():
    texts = " ".join(gen.NON_FINANCIAL_TEMPLATES)
    for marker in ["Available balance", "Kotak", "Axis Bank Card", "Amazon Pay", "Paytm Wallet"]:
        assert marker in texts, marker
