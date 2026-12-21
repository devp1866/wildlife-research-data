"""
detect.py — POST /detect endpoint.

Accepts a camera-trap image (multipart upload) and returns
MegaDetector's animal, person, and vehicle detection results.
"""

import logging
from fastapi import APIRouter, UploadFile, File, HTTPException
from starlette.concurrency import run_in_threadpool

from app.schemas.detection import (
    DetectResponse,
    ClassifyResponse,
    AnalyzeResponse,
    BoundingBox,
    HumanActivityInfo,
)
from app.services.inference import analyze_image, detect_animals, get_model_info

logger = logging.getLogger(__name__)
router = APIRouter()
MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB


@router.post("/detect", response_model=DetectResponse)
async def detect(file: UploadFile = File(...)) -> DetectResponse:
    """
    Run MegaDetector on an uploaded image.
    Offloaded to worker threadpool to prevent blocking the async event loop.
    """
    allowed_types = {"image/jpeg", "image/png", "image/webp"}
    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=422,
            detail="Unsupported content type. Use JPEG, PNG, or WEBP."
        )

    try:
        image_bytes = await file.read()
        if not image_bytes or len(image_bytes) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="Image size invalid or exceeds 50 MB limit.")
        result = await run_in_threadpool(detect_animals, image_bytes)

        boxes = [BoundingBox(**b) for b in result["boxes"]]
        ha_data = result.get("human_activity")
        ha_info = None
        if ha_data and ha_data.get("detected"):
            ha_boxes = [BoundingBox(**b) for b in ha_data.get("boxes", [])]
            ha_info = HumanActivityInfo(
                detected=True,
                type=ha_data.get("type"),
                person_count=ha_data.get("person_count", 0),
                vehicle_count=ha_data.get("vehicle_count", 0),
                max_confidence=ha_data.get("max_confidence", 0.0),
                boxes=ha_boxes,
            )

        return DetectResponse(
            animal_detected=result["animal_detected"],
            max_confidence=result["max_confidence"],
            boxes=boxes,
            human_activity=ha_info,
            model_info=get_model_info(),
        )
    except HTTPException:
        raise
    except FileNotFoundError as e:
        logger.error(f"Model not found: {e}")
        raise HTTPException(status_code=503, detail="ML model temporarily unavailable")
    except ValueError as e:
        raise HTTPException(status_code=422, detail=f"Invalid image data: {str(e)}")
    except Exception as e:
        logger.exception(f"Detection failed: {e}")
        raise HTTPException(status_code=500, detail="Detection failed due to an internal error")


@router.post("/analyze", response_model=AnalyzeResponse)
async def analyze(file: UploadFile = File(...)) -> AnalyzeResponse:
    """
    Unified high-performance endpoint combining MegaDetector and SpeciesNet.
    Runs detection + crop classification in a single pass on the worker threadpool.
    """
    allowed_types = {"image/jpeg", "image/png", "image/webp"}
    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=422,
            detail="Unsupported content type. Use JPEG, PNG, or WEBP."
        )

    try:
        image_bytes = await file.read()
        if not image_bytes or len(image_bytes) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="Image size invalid or exceeds 50 MB limit.")
        result = await run_in_threadpool(analyze_image, image_bytes)

        boxes = [BoundingBox(**b) for b in result["boxes"]]
        ha_data = result.get("human_activity")
        ha_info = None
        if ha_data and ha_data.get("detected"):
            ha_boxes = [BoundingBox(**b) for b in ha_data.get("boxes", [])]
            ha_info = HumanActivityInfo(
                detected=True,
                type=ha_data.get("type"),
                person_count=ha_data.get("person_count", 0),
                vehicle_count=ha_data.get("vehicle_count", 0),
                max_confidence=ha_data.get("max_confidence", 0.0),
                boxes=ha_boxes,
            )

        cls_info = None
        raw_cls = result.get("classification")
        if raw_cls:
            cls_info = ClassifyResponse(
                species=raw_cls["species"],
                confidence=raw_cls["confidence"],
                top5=raw_cls.get("top5", []),
            )

        return AnalyzeResponse(
            animal_detected=result["animal_detected"],
            max_confidence=result["max_confidence"],
            boxes=boxes,
            human_activity=ha_info,
            classification=cls_info,
            inference_time_ms=result.get("inference_time_ms", 0.0),
            model_info=result.get("model_info") or get_model_info(),
        )
    except HTTPException:
        raise
    except FileNotFoundError as e:
        logger.error(f"Model not found: {e}")
        raise HTTPException(status_code=503, detail="ML model temporarily unavailable")
    except ValueError as e:
        raise HTTPException(status_code=422, detail=f"Invalid image data: {str(e)}")
    except Exception as e:
        logger.exception(f"Analysis failed: {e}")
        raise HTTPException(status_code=500, detail="Analysis failed due to an internal error")
