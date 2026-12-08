"""
Synthetic SMS Training Data Generator
Generates labeled NER + classification examples for Indian bank/UPI messages.
Output: data/labeled/train.jsonl, data/labeled/test.jsonl

Words and labels come from serve/sms_tokens.py, the same word split inference uses.
Entities are located by character offsets, so values glued to other text
('Rs.250', '29-09-24.') are labelled, and a template whose entity can't be found
raises instead of silently producing an unlabelled example.
"""

import hashlib
import json
import random
import sys
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "serve"))
from sms_tokens import label_entities, word_spans  # noqa: E402

random.seed(42)

# ── helpers ──────────────────────────────────────────────────────────────────

def rand_amount():
    choices = [
        round(random.uniform(10, 500), 2),
        round(random.uniform(500, 5000), 2),
        round(random.uniform(5000, 50000), 2),
        float(random.randint(1, 500) * 10),
    ]
    return random.choice(choices)


def fmt_amount(amount, style=None):
    """Bank formats: '250', '250.5', '250.50', '1,250.00', Indian grouping '1,23,456.00'."""
    style = style or random.choice(["plain", "plain2", "grouped2", "dot1"])
    if style == "plain":
        return str(int(amount)) if amount == int(amount) else f"{amount:.2f}"
    if style == "dot1":
        return f"{amount:.1f}"
    whole, frac = f"{amount:.2f}".split(".")
    if style == "grouped2" and len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups + [tail])
    return f"{whole}.{frac}"


def money():
    """(currency prefix as written, currency surface to label)."""
    return random.choice([("Rs.", "Rs"), ("Rs ", "Rs"), ("INR ", "INR"), ("₹", "₹"), ("Rs.", "Rs")])


def rand_date(fmt=None):
    fmt = fmt or random.choice(["%d-%m-%y", "%d/%m/%y", "%d-%b-%y", "%d%b%y", "%d/%m/%Y", "%d-%m-%Y"])
    base = datetime(2024, 1, 1)
    return (base + timedelta(days=random.randint(0, 900))).strftime(fmt)


def rand_time():
    return f"{random.randint(0, 23):02d}:{random.randint(0, 59):02d}"


def rand_last4():
    return str(random.randint(1000, 9999))


def rand_upi_ref():
    return str(random.randint(100000000000, 999999999999))


def rand_bank_ref():
    return str(random.randint(10000000000, 99999999999))


MERCHANTS = [
    "SWIGGY", "ZOMATO", "AMAZON", "FLIPKART", "MYNTRA",
    "BIGBASKET", "BLINKIT", "ZEPTO", "UBER", "OLA", "RAPIDO",
    "NETFLIX", "HOTSTAR", "SPOTIFY", "APPLE", "GOOGLE",
    "IRCTC", "MAKEMYTRIP", "GOIBIBO", "AIRTEL", "JIO",
    "VODAFONE", "BSNL", "RELIANCE", "TATA", "HDFC LIFE",
    "LIC", "SBI LIFE", "BAJAJ", "D-MART", "MORE SUPERMARKET",
    "PETROL STATION", "HOSPITAL", "APOLLO PHARMACY", "1MG",
    "PRACTO", "NYKAA", "MEESHO", "SNAPDEAL", "PAYTM MALL", "CROMA",
    "Swiggy", "Zomato", "Amazon", "Starbucks", "Dominos",
]

PERSONS = [
    "Rahul", "Priya", "Amit", "Sneha", "Rohan",
    "Neha", "Vikram", "Pooja", "Arjun", "Deepa",
    "Suresh", "Kavya", "Kiran", "Anjali", "Manish",
    "RAHUL K", "PRIYA SHARMA", "AMIT KUMAR", "ACME CORP", "INFOSYS LTD",
]

VPA_HANDLES = ["icici", "ybl", "okaxis", "okhdfcbank", "paytm", "upi", "axl", "ibl"]

BANKS = ["SBI", "HDFC", "ICICI", "Axis", "Kotak"]


def rand_vpa():
    name = random.choice(["swiggy", "zomato", "amazonpay", "rahul.k", "priya22", "blinkit", "uber", "98765" + rand_last4()])
    return f"{name}@{random.choice(VPA_HANDLES)}"


def make_example(text, entities, is_financial=True):
    tokens, tags = label_entities(text, entities)
    return {"text": text, "tokens": tokens, "ner_tags": tags, "is_financial": is_financial}


# ── Financial templates ───────────────────────────────────────────────────────
# Each returns make_example(text, entities). Entity surfaces must appear in the
# text on word boundaries; TRANSACTION_TYPE, ACCOUNT_REF and CURRENCY must be one word.

def gen_sbi_upi_debit():
    amt, last4, merchant = fmt_amount(rand_amount(), "dot1"), rand_last4(), random.choice(MERCHANTS + PERSONS)
    date = rand_date("%d%b%y")
    with_date = random.random() < 0.8
    text = (
        f"Dear UPI user A/C X{last4} debited by {amt}{f' on date {date}' if with_date else ''} "
        f"trf to {merchant} Refno {rand_upi_ref()}. If not u? call 1800111109. -SBI"
    )
    ents = [(f"X{last4}", "ACCOUNT_REF"), ("debited", "TRANSACTION_TYPE"), (amt, "AMOUNT"), (merchant, "MERCHANT")]
    if with_date:
        ents.append((date, "DATE"))
    return make_example(text, ents)


def gen_sbi_account_credit():
    amt, last4, person = fmt_amount(rand_amount()), rand_last4(), random.choice(PERSONS)
    date = rand_date("%d%b%y")
    text = (
        f"Dear SBI User, your A/c X{last4}-credited by Rs.{amt} on {date} "
        f"transfer from {person} Ref No {rand_bank_ref()} -SBI"
    )
    return make_example(text, [
        (f"X{last4}", "ACCOUNT_REF"), ("credited", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"),
        (amt, "AMOUNT"), (date, "DATE"), (person, "MERCHANT"),
    ])


def gen_sbi_debit():
    amt, merchant, date, last4 = fmt_amount(rand_amount()), random.choice(MERCHANTS), rand_date(), rand_last4()
    cur, cur_s = money()
    text = (
        f"Your A/c XX{last4} is debited for {cur}{amt} "
        f"on {date} to {merchant}. Ref No {rand_bank_ref()}. "
        f"If not done by you, call 18004253800. -SBI"
    )
    return make_example(text, [
        (f"XX{last4}", "ACCOUNT_REF"), ("debited", "TRANSACTION_TYPE"), (cur_s, "CURRENCY"),
        (amt, "AMOUNT"), (date, "DATE"), (merchant, "MERCHANT"),
    ])


def gen_hdfc_debit():
    amt, merchant, last4 = fmt_amount(rand_amount()), random.choice(MERCHANTS), rand_last4()
    date = rand_date("%d/%m/%Y")
    text = (
        f"HDFC Bank: Rs.{amt} debited from a/c **{last4} "
        f"on {date} at {rand_time()}. Info: {merchant}. "
        f"Not you? Call 18002586161."
    )
    return make_example(text, [
        ("Rs", "CURRENCY"), (amt, "AMOUNT"), ("debited", "TRANSACTION_TYPE"),
        (last4, "ACCOUNT_REF"), (date, "DATE"), (merchant, "MERCHANT"),
    ])


def gen_icici_account_debit():
    amt, merchant = fmt_amount(rand_amount(), random.choice(["plain2", "grouped2"])), random.choice(MERCHANTS)
    last3 = str(random.randint(100, 999))
    date = rand_date("%d-%b-%y")
    text = (
        f"ICICI Bank Acct XX{last3} debited for Rs {amt} on {date}; {merchant} credited. "
        f"UPI:{rand_upi_ref()}. Call 18002662 for dispute. SMS BLOCK {last3} to 9215676766."
    )
    return make_example(text, [
        (f"XX{last3}", "ACCOUNT_REF"), ("debited", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"),
        (amt, "AMOUNT"), (date, "DATE"), (merchant, "MERCHANT"), ("UPI", "PAYMENT_METHOD"),
    ])


def gen_icici_account_credit():
    amt, person = fmt_amount(rand_amount(), "grouped2"), random.choice(PERSONS)
    last3 = str(random.randint(100, 999))
    date = rand_date("%d-%b-%y")
    text = (
        f"Dear Customer, Acct XX{last3} is credited with Rs {amt} on {date} from {person}. "
        f"UPI:{rand_upi_ref()}-ICICI Bank."
    )
    return make_example(text, [
        (f"XX{last3}", "ACCOUNT_REF"), ("credited", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"),
        (amt, "AMOUNT"), (date, "DATE"), (person, "MERCHANT"), ("UPI", "PAYMENT_METHOD"),
    ])


def gen_card_spend():
    bank = random.choice(["ICICI Bank", "HDFC Bank", "SBI", "Axis Bank", "Kotak Bank"])
    amt, merchant, last4 = fmt_amount(rand_amount(), "grouped2"), random.choice(MERCHANTS), rand_last4()
    date = rand_date(random.choice(["%d-%b-%y", "%d/%m/%y", "%d-%m-%y"]))
    limit = fmt_amount(rand_amount() * 20, "grouped2")
    form = random.random()
    if form < 0.4:
        text = (
            f"INR {amt} spent using {bank} Card XX{last4} on {date} on {merchant}. "
            f"Avl Limit: INR {limit}. If not you, call 1800 2662/SMS BLOCK {last4} to 9215676766"
        )
        ents = [("INR", "CURRENCY"), (amt, "AMOUNT"), ("spent", "TRANSACTION_TYPE"), (f"XX{last4}", "ACCOUNT_REF")]
    elif form < 0.75:
        text = (
            f"Rs.{amt} spent on your {bank} Credit Card ending {last4} at {merchant} on {date}. "
            f"Trxn. not done by you? Report at https://sbicard.com/Dispute"
        )
        ents = [("Rs", "CURRENCY"), (amt, "AMOUNT"), ("spent", "TRANSACTION_TYPE"), (last4, "ACCOUNT_REF")]
    else:
        text = (
            f"Alert: INR {amt} spent on {bank} Credit Card ending {last4} "
            f"at {merchant} on {date}. Available limit: INR {limit}."
        )
        ents = [("INR", "CURRENCY"), (amt, "AMOUNT"), ("spent", "TRANSACTION_TYPE"), (last4, "ACCOUNT_REF")]
    method = "Credit Card" if "Credit Card" in text else "Card"
    return make_example(text, ents + [(merchant, "MERCHANT"), (date, "DATE"), (method, "PAYMENT_METHOD")])


def gen_axis_debit():
    amt, merchant, date, last4 = fmt_amount(rand_amount()), random.choice(MERCHANTS), rand_date(), rand_last4()
    text = (
        f"INR {amt} debited from Axis Bank A/c XX{last4} "
        f"on {date} at {merchant}. Call 18004195959 if not done by you."
    )
    return make_example(text, [
        ("INR", "CURRENCY"), (amt, "AMOUNT"), ("debited", "TRANSACTION_TYPE"),
        (f"XX{last4}", "ACCOUNT_REF"), (date, "DATE"), (merchant, "MERCHANT"),
    ])


def rand_time_s():
    return f"{rand_time()}:{random.randint(0, 59):02d}"


def rand_payee():
    """A merchant, a person, or a VPA: who UPI money goes to."""
    return random.choice([random.choice(MERCHANTS), random.choice(PERSONS), rand_vpa()])


# Bank formats below follow the layout of real alerts but are *assumed* until a masked
# real SMS confirms them (same policy as the rules in Frontend/src/sms/patterns.ts).

def gen_hdfc_upi_sent():
    amt, last4, to = fmt_amount(rand_amount(), random.choice(["plain2", "plain"])), rand_last4(), rand_payee()
    date = rand_date("%d/%m/%y")
    sep = random.choice(["\n", " "])
    text = sep.join([
        f"Sent Rs.{amt}", f"From HDFC Bank A/C *{last4}", f"To {to}", f"On {date}",
        f"Ref {rand_upi_ref()}", "Not You?", "Call 18002586161/SMS BLOCK UPI to 7308080808",
    ])
    return make_example(text, [
        ("Sent", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"), (last4, "ACCOUNT_REF"),
        (to, "MERCHANT"), (date, "DATE"), ("UPI", "PAYMENT_METHOD"),
    ])


def gen_hdfc_credit():
    amt, last4, vpa = fmt_amount(rand_amount(), random.choice(["plain2", "grouped2"])), rand_last4(), rand_vpa()
    date = rand_date("%d-%m-%y")
    text = (
        f"Credit Alert!\nRs.{amt} credited to HDFC Bank A/c XX{last4} on {date} "
        f"from VPA {vpa} (UPI {rand_upi_ref()})"
    )
    return make_example(text, [
        ("credited", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"), (f"XX{last4}", "ACCOUNT_REF"),
        (date, "DATE"), (vpa, "MERCHANT"), ("UPI", "PAYMENT_METHOD"),
    ])


def gen_hdfc_card_spend():
    amt, merchant, last4 = fmt_amount(rand_amount(), random.choice(["plain", "plain2", "grouped2"])), random.choice(MERCHANTS), rand_last4()
    date = rand_date("%Y-%m-%d")
    bal = fmt_amount(rand_amount() * 20, "plain")
    text = (
        f"Spent Rs.{amt} On HDFC Bank Card {last4} At {merchant} On {date}:{rand_time_s()} "
        f"Bal Rs.{bal} Not You? Call 18002586161/SMS BLOCK DC {last4} to 7308080808"
    )
    return make_example(text, [
        ("Spent", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"), ("Card", "PAYMENT_METHOD"),
        (last4, "ACCOUNT_REF"), (merchant, "MERCHANT"), (date, "DATE"),
    ])


def gen_axis_upi_debit():
    amt, last4, merchant = fmt_amount(rand_amount(), "plain2"), rand_last4(), random.choice(MERCHANTS)
    date = rand_date("%d-%m-%y")
    text = (
        f"INR {amt} debited\nA/c no. XX{last4}\n{date}, {rand_time_s()}\n"
        f"UPI/P2M/{rand_upi_ref()}/{merchant}\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank"
    )
    return make_example(text, [
        ("INR", "CURRENCY"), (amt, "AMOUNT"), ("debited", "TRANSACTION_TYPE"), (f"XX{last4}", "ACCOUNT_REF"),
        (date, "DATE"), ("UPI", "PAYMENT_METHOD"), (merchant, "MERCHANT"),
    ])


def gen_axis_credit():
    amt, last4, person = fmt_amount(rand_amount(), random.choice(["plain2", "grouped2"])), rand_last4(), random.choice(PERSONS)
    date = rand_date("%d-%m-%y")
    text = (
        f"INR {amt} credited\nA/c no. XX{last4}\n{date}, {rand_time_s()} IST\n"
        f"UPI/P2A/{rand_upi_ref()}/{person}\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank"
    )
    return make_example(text, [
        ("INR", "CURRENCY"), (amt, "AMOUNT"), ("credited", "TRANSACTION_TYPE"), (f"XX{last4}", "ACCOUNT_REF"),
        (date, "DATE"), ("UPI", "PAYMENT_METHOD"), (person, "MERCHANT"),
    ])


def gen_axis_card_spend():
    amt, last4, merchant = fmt_amount(rand_amount(), "grouped2"), rand_last4(), random.choice(MERCHANTS)
    date = rand_date("%d-%m-%y")
    limit = fmt_amount(rand_amount() * 20, "grouped2")
    text = (
        f"Spent\nCard no. XX{last4}\nINR {amt}\n{date} {rand_time_s()}\n{merchant}\n"
        f"Avl Lmt INR {limit}\nSMS BLOCK {last4} to 919951860002, if not you - Axis Bank"
    )
    return make_example(text, [
        ("Spent", "TRANSACTION_TYPE"), ("Card", "PAYMENT_METHOD"), (f"XX{last4}", "ACCOUNT_REF"),
        ("INR", "CURRENCY"), (amt, "AMOUNT"), (date, "DATE"), (merchant, "MERCHANT"),
    ])


def gen_kotak_upi_sent():
    amt, last4, to = fmt_amount(rand_amount(), "plain2"), rand_last4(), rand_payee()
    date = rand_date("%d-%m-%y")
    text = (
        f"Sent Rs.{amt} from Kotak Bank AC X{last4} to {to} on {date}.UPI Ref {rand_upi_ref()}. "
        f"Not you, kotak.com/fraud"
    )
    return make_example(text, [
        ("Sent", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"), (f"X{last4}", "ACCOUNT_REF"),
        (to, "MERCHANT"), (date, "DATE"), ("UPI", "PAYMENT_METHOD"),
    ])


def gen_kotak_upi_received():
    amt, last4 = fmt_amount(rand_amount(), "plain2"), rand_last4()
    frm = random.choice([random.choice(PERSONS), rand_vpa()])
    date = rand_date("%d-%m-%y")
    text = f"Received Rs.{amt} in your Kotak Bank AC X{last4} from {frm} on {date}.UPI Ref:{rand_upi_ref()}."
    return make_example(text, [
        ("Received", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"), (f"X{last4}", "ACCOUNT_REF"),
        (frm, "MERCHANT"), (date, "DATE"), ("UPI", "PAYMENT_METHOD"),
    ])


def gen_kotak_account_debit():
    amt, last4, merchant = fmt_amount(rand_amount(), random.choice(["plain2", "grouped2"])), rand_last4(), random.choice(MERCHANTS + PERSONS)
    date = rand_date("%d-%m-%Y")
    mode = random.choice(["IMPS", "NEFT", "RTGS"])
    text = (
        f"Rs.{amt} is debited from Kotak Bank a/c XX{last4} on {date} to {merchant} via {mode}. "
        f"Ref {rand_bank_ref()}. If not done by you, call 18602662666"
    )
    return make_example(text, [
        ("Rs", "CURRENCY"), (amt, "AMOUNT"), ("debited", "TRANSACTION_TYPE"), (f"XX{last4}", "ACCOUNT_REF"),
        (date, "DATE"), (merchant, "MERCHANT"), (mode, "PAYMENT_METHOD"),
    ])


def gen_kotak_account_credit():
    amt, last4, person = fmt_amount(rand_amount() * 3, "grouped2"), rand_last4(), random.choice(PERSONS)
    date = rand_date("%d-%m-%Y")
    mode = random.choice(["IMPS", "NEFT"])
    bal = fmt_amount(rand_amount() * 10, "grouped2")
    text = (
        f"Your Kotak Bank A/c XX{last4} is credited with Rs.{amt} on {date} by {mode} from {person}. "
        f"Avl Bal Rs.{bal}"
    )
    return make_example(text, [
        (f"XX{last4}", "ACCOUNT_REF"), ("credited", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"),
        (date, "DATE"), (mode, "PAYMENT_METHOD"), (person, "MERCHANT"),
    ])


def gen_kotak_card_spend():
    amt, last4, merchant = fmt_amount(rand_amount(), "grouped2"), rand_last4(), random.choice(MERCHANTS)
    date = rand_date("%d-%b-%Y")
    limit = fmt_amount(rand_amount() * 20, "grouped2")
    text = (
        f"INR {amt} spent on Kotak Credit Card x{last4} on {date} at {merchant}. "
        f"Avl limit: INR {limit}. Not you? Call 18602662666"
    )
    return make_example(text, [
        ("INR", "CURRENCY"), (amt, "AMOUNT"), ("spent", "TRANSACTION_TYPE"), ("Credit Card", "PAYMENT_METHOD"),
        (f"x{last4}", "ACCOUNT_REF"), (date, "DATE"), (merchant, "MERCHANT"),
    ])


def gen_vpa_debit():
    amt, last4, vpa, date = fmt_amount(rand_amount()), rand_last4(), rand_vpa(), rand_date()
    cur, cur_s = money()
    bank = random.choice(BANKS)
    text = (
        f"{cur}{amt} debited from {bank} A/c XX{last4} to VPA {vpa} on {date}. "
        f"UPI Ref {rand_upi_ref()}. Not you? Call your bank."
    )
    return make_example(text, [
        (cur_s, "CURRENCY"), (amt, "AMOUNT"), ("debited", "TRANSACTION_TYPE"), (f"XX{last4}", "ACCOUNT_REF"),
        (vpa, "MERCHANT"), (date, "DATE"), ("UPI", "PAYMENT_METHOD"),
    ])


def gen_upi_received():
    amt, person, date = fmt_amount(rand_amount()), random.choice(PERSONS), rand_date()
    cur, cur_s = money()
    text = f"{cur}{amt} received from {person} on {date} via UPI. Ref: {rand_upi_ref()}. Your UPI ID: user@upi"
    return make_example(text, [
        (cur_s, "CURRENCY"), (amt, "AMOUNT"), ("received", "TRANSACTION_TYPE"),
        (person, "MERCHANT"), (date, "DATE"), ("UPI", "PAYMENT_METHOD"),
    ])


def gen_upi_sent():
    amt, person, date = fmt_amount(rand_amount()), random.choice(PERSONS), rand_date()
    cur, cur_s = money()
    text = f"{cur}{amt} sent to {person} via UPI on {date}. UPI Ref: {rand_upi_ref()}. -PhonePe"
    return make_example(text, [
        (cur_s, "CURRENCY"), (amt, "AMOUNT"), ("sent", "TRANSACTION_TYPE"),
        (person, "MERCHANT"), ("UPI", "PAYMENT_METHOD"), (date, "DATE"),
    ])


def gen_gpay_sent():
    amt, person, date = fmt_amount(rand_amount()), random.choice(PERSONS), rand_date()
    text = f"You paid ₹{amt} to {person} on {date}. UPI transaction ID: {rand_upi_ref()}. -Google Pay"
    return make_example(text, [
        ("paid", "TRANSACTION_TYPE"), ("₹", "CURRENCY"), (amt, "AMOUNT"),
        (person, "MERCHANT"), (date, "DATE"), ("UPI", "PAYMENT_METHOD"),
    ])


def gen_paytm():
    amt, merchant = fmt_amount(rand_amount()), random.choice(MERCHANTS)
    text = f"Payment of Rs {amt} to {merchant} successful via Paytm. Transaction ID: {rand_upi_ref()}"
    return make_example(text, [
        ("Payment", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"),
        (merchant, "MERCHANT"), ("Paytm", "PAYMENT_METHOD"),
    ])


def gen_amazon_pay():
    amt, merchant = fmt_amount(rand_amount()), random.choice(MERCHANTS)
    text = f"Amazon Pay: Rs.{amt} paid to {merchant}. Order ref: {rand_upi_ref()}. View receipt in Amazon app."
    return make_example(text, [("Rs", "CURRENCY"), (amt, "AMOUNT"), ("paid", "TRANSACTION_TYPE"), (merchant, "MERCHANT")])


def gen_paytm_wallet():
    amt, merchant = fmt_amount(rand_amount(), random.choice(["plain", "plain2"])), random.choice(MERCHANTS)
    bal = fmt_amount(rand_amount(), "plain2")
    text = (
        f"Paid Rs.{amt} to {merchant} from Paytm Balance. Updated Balance: Paytm Wallet- Rs {bal}. "
        f"Txn ID: {rand_upi_ref()}"
    )
    return make_example(text, [
        ("Paid", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"), (merchant, "MERCHANT"), ("Paytm", "PAYMENT_METHOD"),
    ])


def gen_paytm_upi():
    amt, to, last4 = fmt_amount(rand_amount(), random.choice(["plain", "plain2"])), rand_payee(), rand_last4()
    date = rand_date(random.choice(["%d-%m-%Y", "%d %b %Y"]))
    text = (
        f"Paid Rs.{amt} to {to} using Paytm UPI from {random.choice(BANKS)} Bank a/c XX{last4} on {date}. "
        f"UPI Ref: {rand_upi_ref()}"
    )
    return make_example(text, [
        ("Paid", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"), (to, "MERCHANT"),
        ("Paytm", "PAYMENT_METHOD"), (f"XX{last4}", "ACCOUNT_REF"), (date, "DATE"),
    ])


def gen_paytm_received():
    amt, person = fmt_amount(rand_amount(), random.choice(["plain", "plain2"])), random.choice(PERSONS)
    bal = fmt_amount(rand_amount() * 2, "plain2")
    text = f"Received Rs.{amt} from {person} in your Paytm Wallet. Updated Balance: Rs {bal}"
    return make_example(text, [
        ("Received", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"), (person, "MERCHANT"), ("Paytm", "PAYMENT_METHOD"),
    ])


def gen_amazon_pay_balance():
    amt, merchant = fmt_amount(rand_amount(), "plain2"), random.choice(MERCHANTS)
    text = f"You have paid Rs.{amt} to {merchant} using Amazon Pay balance. Txn ID: {rand_upi_ref()}."
    return make_example(text, [("paid", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"), (merchant, "MERCHANT")])


def gen_amazon_pay_upi():
    amt, to = fmt_amount(rand_amount(), random.choice(["plain", "plain2"])), rand_payee()
    text = f"Payment of Rs.{amt} to {to} via Amazon Pay UPI is successful. UPI Ref No: {rand_upi_ref()}"
    return make_example(text, [
        ("Payment", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"), (to, "MERCHANT"), ("UPI", "PAYMENT_METHOD"),
    ])


def gen_amazon_pay_refund():
    amt, merchant = fmt_amount(rand_amount(), "plain2"), random.choice(MERCHANTS)
    text = (
        f"Refund of Rs.{amt} for your order from {merchant} has been credited to your Amazon Pay balance. "
        f"Updated balance: Rs.{fmt_amount(rand_amount() * 2, 'plain2')}"
    )
    return make_example(text, [("Rs", "CURRENCY"), (amt, "AMOUNT"), (merchant, "MERCHANT"), ("credited", "TRANSACTION_TYPE")])


def gen_recharge():
    amt = str(random.choice([19, 29, 49, 99, 149, 179, 199, 249, 299, 399, 499, 599, 719, 999]))
    provider = random.choice(["AIRTEL", "JIO", "VI", "BSNL"])
    text = (
        f"Recharge of Rs {amt} for {provider} number XXXXXX{random.randint(1000, 9999)} successful. "
        f"Validity: 28 days. -Paytm"
    )
    return make_example(text, [
        ("Recharge", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"),
        (provider, "MERCHANT"), ("Paytm", "PAYMENT_METHOD"),
    ])


def gen_emi():
    amt, bank, last4, date = fmt_amount(rand_amount()), random.choice(BANKS), rand_last4(), rand_date()
    text = (
        f"EMI of Rs.{amt} debited from your {bank} account XX{last4} "
        f"for loan on {date}. Outstanding balance updated."
    )
    return make_example(text, [
        ("Rs", "CURRENCY"), (amt, "AMOUNT"), ("debited", "TRANSACTION_TYPE"),
        (bank, "MERCHANT"), (f"XX{last4}", "ACCOUNT_REF"), (date, "DATE"),
    ])


def gen_atm_withdrawal():
    amt, last4, date = fmt_amount(float(random.randint(1, 40) * 500), "grouped2"), rand_last4(), rand_date("%d-%m-%Y")
    text = f"Your a/c no. XXXXXXXX{last4} is debited for Rs.{amt} on {date} at ATM SBIN000{random.randint(1, 9)}. -SBI"
    return make_example(text, [
        (f"XXXXXXXX{last4}", "ACCOUNT_REF"), ("debited", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"),
        (amt, "AMOUNT"), (date, "DATE"), ("ATM", "PAYMENT_METHOD"),
    ])


def gen_card_bill_paid():
    amt, last4, date = fmt_amount(rand_amount() * 5, "grouped2"), rand_last4(), rand_date("%d/%m/%y")
    text = (
        f"We have received payment of Rs.{amt} via BBPS on {date} for your SBI Credit Card ending {last4}. "
        f"Your available limit is Rs.{fmt_amount(rand_amount() * 20, 'grouped2')}."
    )
    return make_example(text, [
        ("received", "TRANSACTION_TYPE"), ("Rs", "CURRENCY"), (amt, "AMOUNT"),
        ("BBPS", "PAYMENT_METHOD"), (date, "DATE"), (last4, "ACCOUNT_REF"),
    ])


FINANCIAL_GENERATORS = [
    gen_sbi_upi_debit, gen_sbi_account_credit, gen_sbi_debit, gen_hdfc_debit,
    gen_icici_account_debit, gen_icici_account_credit, gen_card_spend, gen_axis_debit,
    gen_vpa_debit, gen_upi_received, gen_upi_sent, gen_gpay_sent, gen_paytm,
    gen_amazon_pay, gen_recharge, gen_emi, gen_atm_withdrawal, gen_card_bill_paid,
    # HDFC / Axis / Kotak / wallets
    gen_hdfc_upi_sent, gen_hdfc_credit, gen_hdfc_card_spend,
    gen_axis_upi_debit, gen_axis_credit, gen_axis_card_spend,
    gen_kotak_upi_sent, gen_kotak_upi_received, gen_kotak_account_debit, gen_kotak_account_credit, gen_kotak_card_spend,
    gen_paytm_wallet, gen_paytm_upi, gen_paytm_received,
    gen_amazon_pay_balance, gen_amazon_pay_upi, gen_amazon_pay_refund,
]

# ── Non-financial templates (for classifier training) ────────────────────────
# Includes hard negatives: messages that mention money but record no completed transaction.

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
    # hard negatives
    "OTP for transaction of Rs {amt} at {merchant} on your {bank} card ending {last4} is {otp}. Do not share it with anyone. -{bank}",
    "{otp} is your OTP to pay INR {amt} to {merchant}. Valid for 5 mins. Do not share. -{bank}",
    "Get flat Rs {small} cashback on your {bank} Credit Card spends of Rs {amt}. T&C apply. Click https://bank.co/xyz",
    "Dear Customer, Rs {amt} will be debited from Acct XX{last4} on {date} towards {merchant} autopay mandate. -{bank}",
    "Your {bank} Credit Card ending {last4} statement is generated. Total Amt Due Rs.{amt}, Min Amt Due Rs.{small}, payable by {date}.",
    "Your refund of Rs {amt} from {merchant} has been initiated and will be credited in 5-7 working days.",
    "Pre-approved personal loan of Rs {big} is waiting for you! Apply now at https://bank.co/loan. T&C apply. -{bank}",
    "Payment request of Rs {amt} from {person} is pending. Approve in your UPI app only if you know the sender.",
    "Your bill of Rs {amt} for {merchant} is due on {date}. Pay now to avoid late fee.",
    "{bank} Bank: Available balance in A/c XX{last4} is Rs {amt} as on {date}. Call 18002586161 for help.",
    "Amazon Pay: Get Rs {small} cashback on your next payment of Rs {amt} or more at {merchant}. T&C apply.",
    "Paytm: Rs {amt} will be deducted from your Paytm Wallet on {date} for {merchant} subscription. Keep balance ready.",
    "Kotak Bank: Rs {amt} will be debited from AC X{last4} on {date} for {merchant} standing instruction. Maintain balance.",
    "{otp} is the OTP to complete your Axis Bank Card XX{last4} transaction of INR {amt} at {merchant}. Do not share. - Axis Bank",
    "Collect request of Rs {amt} from {person} on Paytm UPI. Pay only if you know the person. Never approve to receive money.",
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
        small=random.choice([50, 100, 250, 500]),
        big=fmt_amount(float(random.randint(1, 20) * 50000), "grouped2"),
        merchant=random.choice(MERCHANTS),
        bank=random.choice(BANKS),
        last4=rand_last4(),
    )
    tokens = [w for w, _, _ in word_spans(text)]
    return {"text": text, "tokens": tokens, "ner_tags": ["O"] * len(tokens), "is_financial": False}


# ── Main generation ───────────────────────────────────────────────────────────

def generate_dataset(n_financial=4000, n_non_financial=1600):
    examples = [random.choice(FINANCIAL_GENERATORS)() for _ in range(n_financial)]
    examples += [gen_non_financial() for _ in range(n_non_financial)]
    random.shuffle(examples)

    # Deduplicate by text hash
    seen, unique = set(), []
    for ex in examples:
        h = hashlib.md5(ex["text"].encode()).hexdigest()
        if h not in seen:
            seen.add(h)
            unique.append(ex)

    split = int(len(unique) * 0.85)
    return unique[:split], unique[split:]


def write_jsonl(examples, path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for ex in examples:
            f.write(json.dumps(ex, ensure_ascii=False) + "\n")
    print(f"Wrote {len(examples)} examples to {path}")


if __name__ == "__main__":
    print("Generating synthetic SMS training data...")
    train, test = generate_dataset()
    write_jsonl(train, "data/labeled/train.jsonl")
    write_jsonl(test, "data/labeled/test.jsonl")

    financial_count = sum(1 for ex in train if ex["is_financial"])
    print(f"\nTrain set: {len(train)} examples ({financial_count} financial, {len(train) - financial_count} non-financial)")
    print(f"Test set:  {len(test)} examples")
