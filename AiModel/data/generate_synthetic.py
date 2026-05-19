"""
Synthetic SMS Training Data Generator
Generates labeled NER + classification examples for Indian bank/UPI messages.
Output: data/labeled/train.jsonl, data/labeled/test.jsonl
"""

import json
import random
import hashlib
from datetime import datetime, timedelta
from pathlib import Path

random.seed(42)

# ── helpers ──────────────────────────────────────────────────────────────────

def rand_amount():
    choices = [
        round(random.uniform(10, 500), 2),
        round(random.uniform(500, 5000), 2),
        round(random.uniform(5000, 50000), 2),
    ]
    return random.choice(choices)

def fmt_amount(amount):
    """Format amount like banks do — no decimals if .00"""
    if amount == int(amount):
        return str(int(amount))
    return f"{amount:.2f}"

def rand_date(fmt="%d-%m-%y"):
    base = datetime(2024, 1, 1)
    delta = timedelta(days=random.randint(0, 500))
    return (base + delta).strftime(fmt)

def rand_time():
    h = random.randint(0, 23)
    m = random.randint(0, 59)
    return f"{h:02d}:{m:02d}"

def rand_last4():
    return str(random.randint(1000, 9999))

def rand_upi_ref():
    return str(random.randint(100000000000, 999999999999))

def rand_bank_ref():
    return str(random.randint(10000000000, 99999999999))

MERCHANTS = [
    "SWIGGY", "ZOMATO", "AMAZON", "FLIPKART", "MYNTRA",
    "BIGBASKET", "BLINKIT", "ZEPTO", "UBER", "OLA",
    "NETFLIX", "HOTSTAR", "SPOTIFY", "APPLE", "GOOGLE",
    "IRCTC", "MAKEMYTRIP", "GOIBIBO", "AIRTEL", "JIO",
    "VODAFONE", "BSNL", "RELIANCE", "TATA", "HDFC LIFE",
    "LIC", "SBI LIFE", "BAJAJ", "D-MART", "MORE SUPERMARKET",
    "PETROL STATION", "HOSPITAL", "APOLLO PHARMACY", "1MG",
    "PRACTO", "NYKAA", "MEESHO", "SNAPDEAL", "PAYTM MALL",
]

PERSONS = [
    "Rahul", "Priya", "Amit", "Sneha", "Rohan",
    "Neha", "Vikram", "Pooja", "Arjun", "Deepa",
    "Suresh", "Kavya", "Kiran", "Anjali", "Manish",
]

PAYMENT_METHODS = ["UPI", "CARD", "NET BANKING", "NEFT", "IMPS", "RTGS"]
CATEGORIES = ["Food", "Shopping", "Travel", "Entertainment", "Utilities", "Health", "Transfer"]

# ── NER label helpers ─────────────────────────────────────────────────────────

def tokenize(text):
    """Simple whitespace + punctuation tokenizer."""
    import re
    return re.findall(r"[\w.@]+|[₹,\-:/]", text)

def bio_tag(tokens, entities):
    """
    entities: list of (span_string, label)
    Returns list of BIO tags aligned to tokens.
    """
    text_joined = " ".join(tokens)
    tags = ["O"] * len(tokens)

    for span, label in entities:
        span_tokens = tokenize(span)
        n = len(span_tokens)
        for i in range(len(tokens) - n + 1):
            if tokens[i:i+n] == span_tokens:
                tags[i] = f"B-{label}"
                for j in range(1, n):
                    tags[i+j] = f"I-{label}"
                break
    return tags

def make_example(text, entities, is_financial=True):
    tokens = tokenize(text)
    tags = bio_tag(tokens, entities)
    return {
        "text": text,
        "tokens": tokens,
        "ner_tags": tags,
        "is_financial": is_financial,
    }

# ── Template generators ───────────────────────────────────────────────────────

def gen_sbi_debit():
    amt = rand_amount()
    merchant = random.choice(MERCHANTS)
    date = rand_date()
    ref = rand_bank_ref()
    last4 = rand_last4()
    text = (
        f"Your A/c XX{last4} is debited for INR {fmt_amount(amt)} "
        f"on {date} to {merchant}. Ref No {ref}. "
        f"If not done by you, call 18004253800. -SBI"
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        ("INR", "CURRENCY"),
        (merchant, "MERCHANT"),
        (date, "DATE"),
    ]
    return make_example(text, entities)

def gen_hdfc_debit():
    amt = rand_amount()
    merchant = random.choice(MERCHANTS)
    date = rand_date("%d/%m/%Y")
    time = rand_time()
    last4 = rand_last4()
    text = (
        f"HDFC Bank: Rs.{fmt_amount(amt)} debited from a/c **{last4} "
        f"on {date} at {time}. Info: {merchant}. "
        f"Not you? Call 18002586161."
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        (merchant, "MERCHANT"),
        (date, "DATE"),
    ]
    return make_example(text, entities)

def gen_icici_debit():
    amt = rand_amount()
    merchant = random.choice(MERCHANTS)
    date = rand_date("%d-%b-%y")
    last4 = rand_last4()
    ref = rand_bank_ref()
    text = (
        f"ICICI Bank Acct XX{last4} debited INR {fmt_amount(amt)} "
        f"on {date} {rand_time()};{merchant};Ref {ref}. "
        f"Dispute? icicibank.com/dispute"
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        ("INR", "CURRENCY"),
        (merchant, "MERCHANT"),
        (date, "DATE"),
    ]
    return make_example(text, entities)

def gen_axis_debit():
    amt = rand_amount()
    merchant = random.choice(MERCHANTS)
    date = rand_date()
    last4 = rand_last4()
    text = (
        f"INR {fmt_amount(amt)} debited from Axis Bank A/c XX{last4} "
        f"on {date} at {merchant}. "
        f"Call 18004195959 if not done by you."
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        ("INR", "CURRENCY"),
        (merchant, "MERCHANT"),
        (date, "DATE"),
    ]
    return make_example(text, entities)

def gen_upi_received():
    amt = rand_amount()
    person = random.choice(PERSONS)
    ref = rand_upi_ref()
    date = rand_date()
    text = (
        f"Rs.{fmt_amount(amt)} received from {person} on {date} "
        f"via UPI. Ref: {ref}. Your UPI ID: user@upi"
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        (person, "MERCHANT"),
        (date, "DATE"),
        ("UPI", "PAYMENT_METHOD"),
    ]
    return make_example(text, entities)

def gen_upi_sent():
    amt = rand_amount()
    person = random.choice(PERSONS)
    ref = rand_upi_ref()
    date = rand_date()
    text = (
        f"Rs.{fmt_amount(amt)} sent to {person} via UPI on {date}. "
        f"UPI Ref: {ref}. -PhonePe"
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        (person, "MERCHANT"),
        (date, "DATE"),
        ("UPI", "PAYMENT_METHOD"),
    ]
    return make_example(text, entities)

def gen_gpay_sent():
    amt = rand_amount()
    person = random.choice(PERSONS)
    ref = rand_upi_ref()
    date = rand_date()
    text = (
        f"You paid ₹{fmt_amount(amt)} to {person} on {date}. "
        f"UPI transaction ID: {ref}. -Google Pay"
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        (person, "MERCHANT"),
        (date, "DATE"),
        ("UPI", "PAYMENT_METHOD"),
    ]
    return make_example(text, entities)

def gen_paytm():
    amt = rand_amount()
    merchant = random.choice(MERCHANTS)
    ref = rand_upi_ref()
    text = (
        f"Payment of Rs {fmt_amount(amt)} to {merchant} successful via Paytm. "
        f"Transaction ID: {ref}"
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        (merchant, "MERCHANT"),
        ("Paytm", "PAYMENT_METHOD"),
    ]
    return make_example(text, entities)

def gen_amazon_pay():
    amt = rand_amount()
    merchant = random.choice(MERCHANTS)
    ref = rand_upi_ref()
    text = (
        f"Amazon Pay: Rs.{fmt_amount(amt)} paid to {merchant}. "
        f"Order ref: {ref}. View receipt in Amazon app."
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        (merchant, "MERCHANT"),
    ]
    return make_example(text, entities)

def gen_credit_card():
    amt = rand_amount()
    merchant = random.choice(MERCHANTS)
    last4 = rand_last4()
    date = rand_date("%d-%m-%y")
    text = (
        f"Alert: INR {fmt_amount(amt)} spent on HDFC Credit Card ending {last4} "
        f"at {merchant} on {date}. "
        f"Available limit: INR {fmt_amount(rand_amount() * 10)}."
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        ("INR", "CURRENCY"),
        (merchant, "MERCHANT"),
        (date, "DATE"),
        ("Credit Card", "PAYMENT_METHOD"),
    ]
    return make_example(text, entities)

def gen_recharge():
    amt = random.choice([19, 29, 49, 99, 149, 179, 199, 249, 299, 399, 499, 599, 719, 999])
    provider = random.choice(["AIRTEL", "JIO", "VI", "BSNL"])
    number = f"XXXXXX{random.randint(1000,9999)}"
    text = (
        f"Recharge of Rs {amt} for {provider} number {number} successful. "
        f"Validity: 28 days. -Paytm"
    )
    entities = [
        (str(amt), "AMOUNT"),
        (provider, "MERCHANT"),
        ("Paytm", "PAYMENT_METHOD"),
    ]
    return make_example(text, entities)

def gen_emi():
    amt = rand_amount()
    bank = random.choice(["HDFC", "SBI", "ICICI", "Axis"])
    last4 = rand_last4()
    date = rand_date()
    text = (
        f"EMI of Rs.{fmt_amount(amt)} debited from your {bank} account XX{last4} "
        f"for loan on {date}. Outstanding balance updated."
    )
    entities = [
        (fmt_amount(amt), "AMOUNT"),
        (date, "DATE"),
        (bank, "MERCHANT"),
    ]
    return make_example(text, entities)

# ── Non-financial templates (for classifier training) ────────────────────────

NON_FINANCIAL_TEMPLATES = [
    "Your OTP for login is {otp}. Valid for 10 minutes. Do not share with anyone. -SBI",
    "Dear Customer, your account statement for the period {date} is available. Login to net banking.",
    "Verify your mobile number. Your OTP is {otp}. -Amazon",
    "Your order #{ref} has been shipped. Expected delivery by {date}.",
    "Hi {person}, your appointment is confirmed for {date} at {time}.",
    "BSNL: Your number is active. Balance valid till {date}.",
    "Reminder: Your credit card bill is due on {date}. Minimum payment: Rs {amt}.",
    "Lucky winner! You have won Rs 10 lakh. Click here to claim: http://fake.url",
    "Dear user, your KYC is pending. Update by {date} to avoid service interruption.",
    "Your feedback is important. Rate your recent experience: http://survey.link",
    "Flash sale! Up to 80% off on all electronics. Shop now at AMAZON. Offer ends {date}.",
    "Season's greetings from HDFC Bank. Wishing you a prosperous New Year.",
    "Your PF balance has been updated. Check on EPFO portal.",
    "Meeting rescheduled to {date} at {time}. Please confirm attendance.",
    "Traffic alert on NH48. Alternate route via {merchant} suggested.",
]

def gen_non_financial():
    template = random.choice(NON_FINANCIAL_TEMPLATES)
    text = template.format(
        otp=random.randint(100000, 999999),
        date=rand_date(),
        time=rand_time(),
        ref=rand_bank_ref(),
        person=random.choice(PERSONS),
        amt=fmt_amount(rand_amount()),
        merchant=random.choice(MERCHANTS),
    )
    return {
        "text": text,
        "tokens": tokenize(text),
        "ner_tags": ["O"] * len(tokenize(text)),
        "is_financial": False,
    }

# ── Main generation ───────────────────────────────────────────────────────────

FINANCIAL_GENERATORS = [
    gen_sbi_debit,
    gen_hdfc_debit,
    gen_icici_debit,
    gen_axis_debit,
    gen_upi_received,
    gen_upi_sent,
    gen_gpay_sent,
    gen_paytm,
    gen_amazon_pay,
    gen_credit_card,
    gen_recharge,
    gen_emi,
]

def generate_dataset(n_financial=3000, n_non_financial=1000):
    examples = []

    for _ in range(n_financial):
        gen = random.choice(FINANCIAL_GENERATORS)
        examples.append(gen())

    for _ in range(n_non_financial):
        examples.append(gen_non_financial())

    random.shuffle(examples)

    # Deduplicate by text hash
    seen = set()
    unique = []
    for ex in examples:
        h = hashlib.md5(ex["text"].encode()).hexdigest()
        if h not in seen:
            seen.add(h)
            unique.append(ex)

    split = int(len(unique) * 0.85)
    train = unique[:split]
    test = unique[split:]

    return train, test

def write_jsonl(examples, path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for ex in examples:
            f.write(json.dumps(ex, ensure_ascii=False) + "\n")
    print(f"Wrote {len(examples)} examples to {path}")

if __name__ == "__main__":
    print("Generating synthetic SMS training data...")
    train, test = generate_dataset(n_financial=3000, n_non_financial=1000)
    write_jsonl(train, "data/labeled/train.jsonl")
    write_jsonl(test, "data/labeled/test.jsonl")

    financial_count = sum(1 for ex in train if ex["is_financial"])
    print(f"\nTrain set: {len(train)} examples ({financial_count} financial, {len(train)-financial_count} non-financial)")
    print(f"Test set:  {len(test)} examples")
    print("\nSample entry:")
    import pprint
    pprint.pprint(train[0])
