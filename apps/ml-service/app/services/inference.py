"""
inference.py — ML inference wrappers for MegaDetector and SpeciesNet.

Production pipeline (per Architecture.md §3.1):
  1. detect_animals()   — MegaDetector v5a: detects animal presence + bounding boxes
  2. classify_species() — SpeciesNetClassifier (google/cameratrapai): 2,000+ wildlife species

SpeciesNet API contract (v5.x):
  - SpeciesNetClassifier.predict(filepath: str, img: PreprocessedImage) -> dict
  - PreprocessedImage(arr: np.ndarray, orig_width: int, orig_height: int)
  - Returns: {"classifications": [{"label": str, "score": float}, ...top-5...]}
             or {"failures": [...]} on error
  - filepath arg is used only for logging — we pass a placeholder string

MegaDetector:
  Loaded via PyTorch hub. MDv5a weights must be downloaded manually.
  See README.md. Expected at: app/models/megadetector/MDv5a.pt
"""

import io
import logging
from pathlib import Path
from typing import Optional

import numpy as np
from PIL import Image, ImageFile

ImageFile.LOAD_TRUNCATED_IMAGES = True

logger = logging.getLogger(__name__)

# ─── Paths ────────────────────────────────────────────────────────────────────
_MODEL_DIR = Path(__file__).parent.parent / "models"
_MEGADETECTOR_PATH = _MODEL_DIR / "megadetector" / "MDv5a.pt"

# ─── Constants ────────────────────────────────────────────────────────────────
DETECTION_THRESHOLD = 0.2   # MegaDetector animal box confidence threshold
MD_IMG_SIZE = 1280          # MegaDetector input resolution


# ─── MegaDetector ─────────────────────────────────────────────────────────────

_megadetector_model = None  # Singleton — loaded once on first call


def _load_megadetector():
    """Load MegaDetector v5 (YOLOv5-based) once and cache it in memory."""
    global _megadetector_model
    if _megadetector_model is not None:
        return _megadetector_model

    if not _MEGADETECTOR_PATH.exists():
        raise FileNotFoundError(
            f"MegaDetector weights not found at {_MEGADETECTOR_PATH}. "
            "Run the download step in README.md before starting the service."
        )

    import torch

    logger.info(f"Loading MegaDetector from {_MEGADETECTOR_PATH} …")
    model = torch.hub.load(
        "ultralytics/yolov5",
        "custom",
        path=str(_MEGADETECTOR_PATH),
        force_reload=False,
        trust_repo=True,
    )
    model.conf = DETECTION_THRESHOLD
    model.eval()
    _megadetector_model = model
    logger.info("MegaDetector loaded successfully.")
    return model


def detect_animals(image_bytes: bytes) -> dict:
    """
    Run MegaDetector v5a on an image to detect animals.

    Returns:
        {
            "animal_detected": bool,
            "max_confidence": float,
            "boxes": [{"x1", "y1", "x2", "y2", "confidence"}]
        }
        All coordinates are normalized to [0, 1].
    """
    model = _load_megadetector()
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    img_w, img_h = img.size

    results = model(img, size=MD_IMG_SIZE)
    detections = results.xyxy[0].cpu().numpy()  # shape: [N, 6] = [x1,y1,x2,y2,conf,cls]

    # MegaDetector classes: 0=animal, 1=person, 2=vehicle
    animal_boxes = [d for d in detections if int(d[5]) == 0]

    if not animal_boxes:
        return {"animal_detected": False, "max_confidence": 0.0, "boxes": []}

    boxes = []
    for d in animal_boxes:
        x1, y1, x2, y2, conf = float(d[0]), float(d[1]), float(d[2]), float(d[3]), float(d[4])
        boxes.append({
            "x1": round(x1 / img_w, 4),
            "y1": round(y1 / img_h, 4),
            "x2": round(x2 / img_w, 4),
            "y2": round(y2 / img_h, 4),
            "confidence": round(conf, 4),
        })

    max_conf = max(b["confidence"] for b in boxes)
    return {"animal_detected": True, "max_confidence": max_conf, "boxes": boxes}


# ─── SpeciesNet Classifier ────────────────────────────────────────────────────

_speciesnet_classifier = None  # Singleton — loaded once, model weights auto-download


def _load_speciesnet() -> "SpeciesNetClassifier":
    """Load SpeciesNetClassifier once and cache it. First call downloads weights."""
    global _speciesnet_classifier
    if _speciesnet_classifier is not None:
        return _speciesnet_classifier

    logger.info("Loading SpeciesNetClassifier (first run auto-downloads model weights) …")
    from speciesnet import SpeciesNetClassifier, DEFAULT_MODEL
    _speciesnet_classifier = SpeciesNetClassifier(model_name=DEFAULT_MODEL)
    logger.info("SpeciesNetClassifier loaded successfully.")
    return _speciesnet_classifier


def classify_species(image_bytes: bytes, box: Optional[dict] = None) -> dict:
    """
    Classify the species visible in an image using SpeciesNetClassifier.

    Args:
        image_bytes: Raw image bytes (JPEG/PNG/etc.).
        box: Optional {"x1", "y1", "x2", "y2"} in normalized [0,1] coords from
             MegaDetector. If provided, the image is cropped to the detected
             animal region before classification for better accuracy.

    Returns:
        {
            "species": str,        # top-1 species label
            "confidence": float,   # top-1 probability [0, 1]
            "top5": [{"label": str, "confidence": float}, ...]
        }
    """
    from speciesnet.utils import PreprocessedImage

    classifier = _load_speciesnet()

    # Load image
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    orig_w, orig_h = img.size

    # Crop to bounding box if provided (focus classifier on detected animal region)
    if box:
        x1 = max(0, int(box["x1"] * orig_w))
        y1 = max(0, int(box["y1"] * orig_h))
        x2 = min(orig_w, int(box["x2"] * orig_w))
        y2 = min(orig_h, int(box["y2"] * orig_h))
        if x2 > x1 and y2 > y1:
            img = img.crop((x1, y1, x2, y2))
            orig_w, orig_h = img.size

    # Convert PIL image to numpy array (RGB uint8) as required by PreprocessedImage
    img_arr = np.array(img, dtype=np.uint8)  # shape: (H, W, 3)

    preprocessed = PreprocessedImage(
        arr=img_arr,
        orig_width=orig_w,
        orig_height=orig_h,
    )

    # Call SpeciesNetClassifier.predict(filepath, img)
    # filepath is used by SpeciesNet only for logging — we pass a placeholder
    result = classifier.predict(filepath="wildlife_image.jpg", img=preprocessed)

    return _parse_classification_result(result)


def _parse_classification_result(result: dict) -> dict:
    """
    Parse SpeciesNetClassifier.predict() output into our standard format.

    SpeciesNet v5.x returns:
      Success: {"filepath": "...", "classifications": [{"label": str, "score": float}, ...]}
      Failure: {"filepath": "...", "failures": ["CLASSIFIER"]}
    """
    if "failures" in result or "classifications" not in result:
        logger.warning(f"SpeciesNet returned a failure or no classifications: {result}")
        return {
            "species": "unknown",
            "confidence": 0.0,
            "top5": [{"label": "unknown", "confidence": 0.0}],
        }

    raw_classifications = result["classifications"]

    top5 = []
    if isinstance(raw_classifications, dict) and "classes" in raw_classifications:
        for i in range(min(5, len(raw_classifications["classes"]))):
            full_label = raw_classifications["classes"][i]
            label = full_label.split(";")[-1] if ";" in full_label else full_label
            top5.append({
                "label": label,
                "confidence": float(raw_classifications["scores"][i]),
            })
    elif isinstance(raw_classifications, list):
        for item in raw_classifications[:5]:
            full_label = item.get("label", "unknown")
            label = full_label.split(";")[-1] if ";" in full_label else full_label
            top5.append({
                "label": label,
                "confidence": float(item.get("score", 0.0)),
            })

    if not top5:
        return {
            "species": "unknown",
            "confidence": 0.0,
            "top5": [{"label": "unknown", "confidence": 0.0}],
        }

    return {
        "species": top5[0]["label"],
        "confidence": top5[0]["confidence"],
        "top5": top5,
    }
