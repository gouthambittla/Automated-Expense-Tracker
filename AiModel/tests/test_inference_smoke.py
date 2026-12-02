"""Smoke tests: the shipped ONNX model loads and classifies obvious cases."""

import pytest

from inference import get_engine


@pytest.fixture(scope="module")
def engine():
    return get_engine()


def test_otp_message_is_not_financial(engine):
    result = engine.extract(
        "Your OTP for login is 482913. Valid for 10 minutes. Do not share with anyone. -SBI"
    )
    assert result["isFinancial"] is False


def test_bank_debit_message_is_financial(engine):
    result = engine.extract(
        "Your A/c XX1234 is debited for INR 1250.50 on 12-03-24 to SWIGGY. "
        "Ref No 12345678901. -SBI"
    )
    assert result["isFinancial"] is True
