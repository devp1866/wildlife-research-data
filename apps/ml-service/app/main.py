"""
main.py — FastAPI application entry point for the Wildlife Research ML Service.
"""

import hmac
import logging
import os

import torch
import uvicorn
from fastapi import Depends, FastAPI, Header, HTTPException

from app.routers import classify, detect

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
)

logger = logging.getLogger(__name__)

_IS_PROD = os.environ.get("ENV", os.environ.get("NODE_ENV", "")).lower() == "production"


def resolve_internal_api_key() -> str:
    """
    Resolves the shared internal auth secret from ML_SERVICE_API_KEY.
    Falls back to legacy API_KEY with a deprecation warning.
    """
    primary = os.environ.get("ML_SERVICE_API_KEY", "").strip()
    if primary:
        return primary

    legacy = os.environ.get("API_KEY", "").strip()
    if legacy:
        logger.warning(
            "DEPRECATION: API_KEY is deprecated; set ML_SERVICE_API_KEY instead."
        )
        return legacy

    return ""


def assert_startup_config() -> None:
    """Fail closed in production when ML_SERVICE_API_KEY is missing."""
    is_prod = os.environ.get("ENV", os.environ.get("NODE_ENV", "")).lower() == "production"
    key = resolve_internal_api_key()
    if is_prod and not key:
        raise RuntimeError(
            "ML_SERVICE_API_KEY is required when ENV=production (refusing to start unauthenticated ML service)."
        )


def verify_internal_api_key(x_internal_api_key: str | None = Header(default=None)):
    """
    Shared-secret authentication between the Node API worker and the internal ML Service.
    Fail-closed in production; enforced whenever configured in non-production.
    """
    expected = resolve_internal_api_key()
    is_prod = os.environ.get("ENV", os.environ.get("NODE_ENV", "")).lower() == "production"
    if is_prod and not expected:
        raise HTTPException(status_code=503, detail="ML service auth misconfigured")
    if expected and (
        not x_internal_api_key or not hmac.compare_digest(x_internal_api_key, expected)
    ):
        raise HTTPException(status_code=401, detail="Unauthorized internal client")


# Enforce fail-closed production check at module import / startup time
assert_startup_config()

# ── CPU Performance Optimization ──────────────────────────────────────────────
cpu_count = os.cpu_count() or 4
torch.set_num_threads(cpu_count)
torch.set_grad_enabled(False)  # Inference only — disable gradient tracking globally
logger.info("PyTorch configured: %d CPU threads, gradients disabled", cpu_count)

_HAS_CUDA = torch.cuda.is_available()
_DEVICE = "gpu" if _HAS_CUDA else "cpu"
_RECOMMENDED_CONCURRENCY = int(
    os.environ.get("ML_CONCURRENCY_OVERRIDE", "3" if _HAS_CUDA else "1")
)

logger.info("Device: %s | Recommended worker concurrency: %d", _DEVICE, _RECOMMENDED_CONCURRENCY)
if _HAS_CUDA:
    logger.info("GPU: %s", torch.cuda.get_device_name(0))
# ──────────────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="Wildlife Research ML Service",
    description=(
        "Internal ML microservice providing animal detection (MegaDetector) "
        "and species classification. Not public-facing — called by the "
        "Node.js API worker only."
    ),
    version="0.6.0",
    docs_url=None if _IS_PROD else "/docs",
    redoc_url=None if _IS_PROD else "/redoc",
    openapi_url=None if _IS_PROD else "/openapi.json",
)

# Register routers protected by internal API key check
app.include_router(detect.router, dependencies=[Depends(verify_internal_api_key)])
app.include_router(classify.router, dependencies=[Depends(verify_internal_api_key)])


@app.get("/health")
def health_check():
    """
    Health-check endpoint.
    Returns service status, detected device (cpu/gpu), and recommended
    BullMQ worker concurrency.
    """
    return {
        "status": "ok",
        "service": "ml-service",
        "version": "0.6.0",
        "device": _DEVICE,
        "cuda_available": _HAS_CUDA,
        "cpu_threads": cpu_count,
        "recommended_concurrency": _RECOMMENDED_CONCURRENCY,
    }


if __name__ == "__main__":
    host = os.environ.get("ML_BIND_HOST", "127.0.0.1")
    port = int(os.environ.get("ML_PORT", "8000"))
    uvicorn.run("app.main:app", host=host, port=port)
