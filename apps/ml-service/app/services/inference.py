"""
inference.py — ML inference wrappers for MegaDetector and SpeciesNet.

Production pipeline (per Architecture.md §3.1):
  1. detect_animals()   — MegaDetector V6 (via PytorchWildlife): detects animal presence + bounding boxes
  2. classify_species() — SpeciesNetClassifier (google/cameratrapai): 2,000+ wildlife species

MegaDetector V6:
  Loaded via PytorchWildlife library. Weights auto-download from HuggingFace on first use (~70 MB).
  No manual download required. Uses the compact YOLOv10-based model variant.
  Classes: 0=animal, 1=person, 2=vehicle (same as V5).
  Recommended threshold: 0.2 (model's own default — balances recall/precision for camera traps).

SpeciesNet API contract (v5.x):
  - SpeciesNetClassifier.predict(filepath: str, img: PreprocessedImage) -> dict
  - PreprocessedImage(arr: np.ndarray, orig_width: int, orig_height: int)
  - Returns: {"classifications": [{"label": str, "score": float}, ...top-5...]}
             or {"failures": [...]} on error
  - filepath arg is used only for logging — we pass a placeholder string
"""

import io
import logging
from typing import Optional

import numpy as np
from PIL import Image, ImageFile

ImageFile.LOAD_TRUNCATED_IMAGES = True

logger = logging.getLogger(__name__)

#  Constants 
# MegaDetector V6 recommended default threshold (same as CLI default).
# 0.2 is well-calibrated for camera-trap images: balances recall vs false positives.
DETECTION_THRESHOLD = 0.2

# Category IDs — identical to V5
_CATEGORY_ANIMAL  = 0
_CATEGORY_PERSON  = 1
_CATEGORY_VEHICLE = 2


# MegaDetector V6 

_megadetector_model = None  # Singleton — loaded once on first call


def _load_megadetector():
    """
    Load MegaDetector V6 (compact YOLOv10 variant) via PytorchWildlife.
    Weights (~70 MB) are auto-downloaded from HuggingFace on first call and
    cached in ~/.cache. Subsequent starts are instant.
    """
    global _megadetector_model
    if _megadetector_model is not None:
        return _megadetector_model

    logger.info("Loading MegaDetector V6 via PytorchWildlife (auto-downloads weights on first run) …")
    from PytorchWildlife.models import detection as pw_detection

    model = pw_detection.MegaDetectorV6(
        version="MDV6-yolov10-e",  # Extra-large YOLOv10 — highest accuracy MDv6 variant
        device="cpu",              # CPU mode; change to "cuda" if GPU is available
    )
    _megadetector_model = model
    logger.info("MegaDetector V6 loaded successfully.")
    return model


def _preprocess_for_inference(image_bytes: bytes) -> bytes:
    """
    Resize image to max 1280px on longest edge before passing to MegaDetector.

    WHY 1280px:
      - MegaDetector was trained/validated at this resolution
      - Going lower (e.g. 640px) risks missing small or distant animals
      - Larger images (e.g. 4000px raw camera trap JPEGs) slow inference 4–8×
        with no meaningful accuracy gain
    NOTE: The ORIGINAL file in S3 is NEVER modified. This resize is in-memory only.
    """
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    max_dim = max(img.size)

    if max_dim <= 1280:
        return image_bytes  # Already small enough — return original bytes unchanged

    img.thumbnail((1280, 1280), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)  # quality=90 safe for detection accuracy
    resized_bytes = buf.getvalue()
    logger.debug(f"Resized image from {max_dim}px → {max(img.size)}px for inference ({len(image_bytes)//1024}KB → {len(resized_bytes)//1024}KB)")
    return resized_bytes


def detect_animals(image_bytes: bytes) -> dict:
    """
    Run MegaDetector V6 on an image to detect animals.

    Returns:
        {
            "animal_detected": bool,
            "max_confidence": float,
            "boxes": [{"x1", "y1", "x2", "y2", "confidence"}]
        }
        All coordinates are normalized to [0, 1].
    """
    model = _load_megadetector()

    # Resize in-memory before inference (3–4× speedup on large camera trap images)
    inference_bytes = _preprocess_for_inference(image_bytes)

    img = Image.open(io.BytesIO(inference_bytes)).convert("RGB")
    img_w, img_h = img.size

    img_arr = np.array(img)
    result = model.single_image_detection(img_arr, img_path="image.jpg")

    detections = result.get("detections")
    if detections is None or len(detections.xyxy) == 0:
        return {"animal_detected": False, "max_confidence": 0.0, "boxes": []}

    xyxy        = detections.xyxy        # np.ndarray shape [N, 4]
    confidences = detections.confidence  # np.ndarray shape [N]
    class_ids   = detections.class_id    # np.ndarray shape [N]

    # Filter to animal class (id=0) above confidence threshold
    animal_mask = (class_ids == _CATEGORY_ANIMAL) & (confidences >= DETECTION_THRESHOLD)
    animal_xyxy = xyxy[animal_mask]
    animal_conf = confidences[animal_mask]

    if len(animal_xyxy) == 0:
        return {"animal_detected": False, "max_confidence": 0.0, "boxes": []}

    boxes = []
    for (x1, y1, x2, y2), conf in zip(animal_xyxy, animal_conf):
        boxes.append({
            "x1": round(float(x1) / img_w, 4),
            "y1": round(float(y1) / img_h, 4),
            "x2": round(float(x2) / img_w, 4),
            "y2": round(float(y2) / img_h, 4),
            "confidence": round(float(conf), 4),
        })

    max_conf = max(b["confidence"] for b in boxes)
    return {"animal_detected": True, "max_confidence": max_conf, "boxes": boxes}


#  SpeciesNet Classifier 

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
