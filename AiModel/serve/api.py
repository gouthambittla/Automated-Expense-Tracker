"""
FastAPI inference server — wraps the ONNX engine as an HTTP microservice.
Runs on localhost:8001 (never exposed publicly).

Endpoints:
  GET  /health       → liveness check
  POST /extract      → { text: str } → structured extraction result
"""

import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, field_validator

from inference import get_engine, CONFIDENCE_THRESHOLD

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger(__name__)

# Model logging: never log the full message text in production to protect privacy
LOG_RAW_TEXT = False  # set True only during local development


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Loading ONNX inference engine...")
    start = time.perf_counter()
    get_engine()  # warm up
    elapsed = int((time.perf_counter() - start) * 1000)
    logger.info(f"Engine ready in {elapsed}ms")
    yield
    logger.info("Shutting down inference server.")


app = FastAPI(
    title="SMS Extractor Inference API",
    description="Internal-only API. Do not expose this port publicly.",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None,       # disable Swagger in production
    redoc_url=None,
)


# ── Request / Response schemas ────────────────────────────────────────────────

class ExtractRequest(BaseModel):
    text: str

    @field_validator("text")
    @classmethod
    def text_not_empty(cls, v):
        if not v or not v.strip():
            raise ValueError("text must not be empty")
        if len(v) > 2000:
            raise ValueError("text exceeds maximum length of 2000 characters")
        return v.strip()


class ExtractResponse(BaseModel):
    isFinancial: bool
    confidence: float
    requiresReview: bool
    amount: float | None
    currency: str | None
    merchant: str | None
    date: str | None
    paymentMethod: str | None
    transactionType: str | None
    accountRef: str | None
    rawEntities: dict
    inferenceMs: int


# ── Endpoints ─────────────────────────────────────────────────────────────────

@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/extract", response_model=ExtractResponse)
def extract(req: ExtractRequest):
    if LOG_RAW_TEXT:
        logger.info(f"extract request: text_len={len(req.text)}")
    else:
        logger.info(f"extract request: text_len={len(req.text)}")

    try:
        engine = get_engine()
        result = engine.extract(req.text)
    except FileNotFoundError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.exception("Inference error")
        raise HTTPException(status_code=500, detail="Inference failed")

    result["requiresReview"] = (
        not result["isFinancial"] is False
        and result["confidence"] < CONFIDENCE_THRESHOLD
    )

    return result


@app.exception_handler(Exception)
async def generic_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error")
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


# ── Entry point ───────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "api:app",
        host="127.0.0.1",   # localhost only — never 0.0.0.0
        port=8001,
        workers=1,
        log_level="info",
    )
