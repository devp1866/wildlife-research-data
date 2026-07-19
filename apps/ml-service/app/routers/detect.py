"""
detect.py — POST /detect endpoint.

Accepts a camera-trap image (multipart upload) and returns
MegaDetector's animal detection result.
"""

import logging
from fastapi import APIRouter, UploadFile, File, HTTPException

from app.schemas.detection import DetectResponse, BoundingBox
from app.services.inference import detect_animals

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/detect", response_model=DetectResponse)
async def detect(file: UploadFile = File(...)) -> DetectResponse:
    """
    Run MegaDetector on an uploaded image.

    Returns animal_detected, max_confidence, and bounding boxes
    for all animal detections above the confidence threshold.
    """
    allowed_types = {"image/jpeg", "image/png", "image/webp"}
    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported content type: {file.content_type}. Use JPEG, PNG, or WEBP."
        )

    try:
        image_bytes = await file.read()
        result = detect_animals(image_bytes)

        boxes = [BoundingBox(**b) for b in result["boxes"]]
        return DetectResponse(
            animal_detected=result["animal_detected"],
            max_confidence=result["max_confidence"],
            boxes=boxes,
        )
    except FileNotFoundError as e:
        # MegaDetector weights not downloaded yet
        logger.error(f"Model not found: {e}")
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        logger.exception(f"Detection failed: {e}")
        raise HTTPException(status_code=500, detail=f"Detection failed: {str(e)}")
