"""
main.py — FastAPI application entry point for the Wildlife Research ML Service.
"""

import hmac
import logging
import os
import torch
from fastapi import Depends, FastAPI, Header, HTTPException
from app.routers import detect, classify

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
)

logger = logging.getLogger(__name__)


def verify_internal_api_key(x_internal_api_key: str | None = Header(default=None)):
    """
    Optional shared-secret defense-in-depth between the Node API Gateway and ML Service.
    Active whenever API_KEY is configured in the environment.
    """
    expected = os.environ.get("API_KEY", "").strip()
    if expected:
        if not x_internal_api_key or not hmac.compare_digest(x_internal_api_key, expected):
            raise HTTPException(status_code=401, detail="Unauthorized internal client")


# ── CPU Performance Optimization ──────────────────────────────────────────────
cpu_count = os.cpu_count() or 4
torch.set_num_threads(cpu_count)
torch.set_grad_enabled(False)  # Inference only — disable gradient tracking globally
logger.info(f"PyTorch configured: {cpu_count} CPU threads, gradients disabled")

_HAS_CUDA = torch.cuda.is_available()
_DEVICE = "gpu" if _HAS_CUDA else "cpu"
_RECOMMENDED_CONCURRENCY = int(os.environ.get("ML_CONCURRENCY_OVERRIDE", "3" if _HAS_CUDA else "1"))

logger.info(f"Device: {_DEVICE} | Recommended Bull concurrency: {_RECOMMENDED_CONCURRENCY}")
if _HAS_CUDA:
    logger.info(f"GPU: {torch.cuda.get_device_name(0)}")
# ──────────────────────────────────────────────────────────────────────────────

_IS_PROD = os.environ.get("ENV", os.environ.get("NODE_ENV", "")).lower() == "production"

app = FastAPI(
    title="Wildlife Research ML Service",
    description=(
        "Internal ML microservice providing animal detection (MegaDetector) "
        "and species classification. Not public-facing — called by the "
        "Node.js API worker only."
    ),
    version="0.5.0",
    docs_url=None if _IS_PROD else "/docs",
    redoc_url=None if _IS_PROD else "/redoc",
    openapi_url=None if _IS_PROD else "/openapi.json",
)

# Register routers protected by internal API key check (when configured)
app.include_router(detect.router, dependencies=[Depends(verify_internal_api_key)])
app.include_router(classify.router, dependencies=[Depends(verify_internal_api_key)])


@app.get("/health")
def health_check():
    """
    Health-check endpoint.
    Returns service status, detected device (cpu/gpu), and recommended
    Bull queue concurrency for the Node.js worker.
    """
    return {
        "status": "ok",
        "service": "ml-service",
        "version": "0.5.0",
        "device": _DEVICE,
        "cuda_available": _HAS_CUDA,
        "cpu_threads": cpu_count,
        "recommended_concurrency": _RECOMMENDED_CONCURRENCY,
    }
