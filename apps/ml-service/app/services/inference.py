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

import hashlib
import importlib.metadata
import io
import logging
import os
import time
from pathlib import Path
from typing import TYPE_CHECKING

import numpy as np
import torch
from PIL import Image, ImageFile

if TYPE_CHECKING:
    from speciesnet import SpeciesNetClassifier

ImageFile.LOAD_TRUNCATED_IMAGES = True
# Prevent decompression bomb attacks while permitting high-resolution camera traps (up to 100 MP)
Image.MAX_IMAGE_PIXELS = 100_000_000
ALLOWED_PIL_FORMATS = ("JPEG", "PNG", "WEBP")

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
_DETECTOR_NAME = "MDV6-yolov10-e"
_cached_model_info: dict | None = None


def _pkg_version(name: str) -> str:
    try:
        return importlib.metadata.version(name)
    except importlib.metadata.PackageNotFoundError:
        return "unknown"


def _compute_weights_sha256(model_obj: object | None = None) -> str | None:
    """Computes SHA-256 of cached MegaDetector weight file if located on disk."""
    explicit_path = os.environ.get("MEGADETECTOR_WEIGHTS_PATH", "").strip()
    candidates: list[Path] = []
    if explicit_path:
        candidates.append(Path(explicit_path))

    # Try common cache locations if model exposes a path attribute
    if model_obj is not None:
        for attr in ("model_path", "weights_path", "ckpt_path"):
            val = getattr(model_obj, attr, None)
            if isinstance(val, (str, Path)):
                candidates.append(Path(val))

    for p in candidates:
        if p.is_file():
            h = hashlib.sha256()
            with p.open("rb") as fh:
                for chunk in iter(lambda: fh.read(1024 * 1024), b""):
                    h.update(chunk)
            return h.hexdigest()
    return None


def get_model_info(force_refresh: bool = False) -> dict:
    """Returns detector & classifier version + weights hash provenance."""
    global _cached_model_info
    if _cached_model_info is not None and not force_refresh:
        return _cached_model_info

    info = {
        "detector": {
            "name": f"MegaDetector/{_DETECTOR_NAME}",
            "version": _pkg_version("PytorchWildlife"),
            "weights_sha256": _compute_weights_sha256(_megadetector_model),
        },
        "classifier": {
            "name": "SpeciesNet",
            "version": _pkg_version("speciesnet"),
        },
    }
    _cached_model_info = info
    return info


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
    img = Image.open(io.BytesIO(image_bytes), formats=ALLOWED_PIL_FORMATS).convert("RGB")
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

    with torch.inference_mode():
        # Resize in-memory before inference (3–4× speedup on large camera trap images)
        inference_bytes = _preprocess_for_inference(image_bytes)

        img = Image.open(io.BytesIO(inference_bytes), formats=ALLOWED_PIL_FORMATS).convert("RGB")
        img_w, img_h = img.size

        img_arr = np.array(img)
        result = model.single_image_detection(img_arr, img_path="image.jpg")

    detections = result.get("detections")
    if detections is None or len(detections.xyxy) == 0:
        return {"animal_detected": False, "max_confidence": 0.0, "boxes": []}

    xyxy        = detections.xyxy        # np.ndarray shape [N, 4]
    confidences = detections.confidence  # np.ndarray shape [N]
    class_ids   = detections.class_id    # np.ndarray shape [N]

    # 1. Animal detections (id=0)
    animal_mask = (class_ids == _CATEGORY_ANIMAL) & (confidences >= DETECTION_THRESHOLD)
    animal_xyxy = xyxy[animal_mask]
    animal_conf = confidences[animal_mask]

    # 2. Person detections (id=1)
    person_mask = (class_ids == _CATEGORY_PERSON) & (confidences >= DETECTION_THRESHOLD)
    person_xyxy = xyxy[person_mask]
    person_conf = confidences[person_mask]

    # 3. Vehicle detections (id=2)
    vehicle_mask = (class_ids == _CATEGORY_VEHICLE) & (confidences >= DETECTION_THRESHOLD)
    vehicle_xyxy = xyxy[vehicle_mask]
    vehicle_conf = confidences[vehicle_mask]

    boxes = []
    for (x1, y1, x2, y2), conf in zip(animal_xyxy, animal_conf):
        boxes.append({
            "x1": round(float(x1) / img_w, 4),
            "y1": round(float(y1) / img_h, 4),
            "x2": round(float(x2) / img_w, 4),
            "y2": round(float(y2) / img_h, 4),
            "confidence": round(float(conf), 4),
            "category": "animal",
        })

    human_boxes = []
    for (x1, y1, x2, y2), conf in zip(person_xyxy, person_conf):
        b = {
            "x1": round(float(x1) / img_w, 4),
            "y1": round(float(y1) / img_h, 4),
            "x2": round(float(x2) / img_w, 4),
            "y2": round(float(y2) / img_h, 4),
            "confidence": round(float(conf), 4),
            "category": "person",
        }
        boxes.append(b)
        human_boxes.append(b)

    for (x1, y1, x2, y2), conf in zip(vehicle_xyxy, vehicle_conf):
        b = {
            "x1": round(float(x1) / img_w, 4),
            "y1": round(float(y1) / img_h, 4),
            "x2": round(float(x2) / img_w, 4),
            "y2": round(float(y2) / img_h, 4),
            "confidence": round(float(conf), 4),
            "category": "vehicle",
        }
        boxes.append(b)
        human_boxes.append(b)

    animal_detected = len(animal_xyxy) > 0
    max_animal_conf = max([float(c) for c in animal_conf], default=0.0)

    person_count = len(person_xyxy)
    vehicle_count = len(vehicle_xyxy)
    human_detected = (person_count > 0 or vehicle_count > 0)
    all_human_conf = [float(c) for c in person_conf] + [float(c) for c in vehicle_conf]
    max_human_conf = max(all_human_conf, default=0.0)

    human_type = None
    if person_count > 0 and vehicle_count > 0:
        human_type = "both"
    elif vehicle_count > 0:
        human_type = "vehicle"
    elif person_count > 0:
        human_type = "person"

    return {
        "animal_detected": animal_detected,
        "max_confidence": round(max_animal_conf, 4),
        "boxes": boxes,
        "human_activity": {
            "detected": human_detected,
            "type": human_type,
            "person_count": person_count,
            "vehicle_count": vehicle_count,
            "max_confidence": round(max_human_conf, 4),
            "boxes": human_boxes,
        },
    }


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


def classify_species(
    image_bytes: bytes | None = None,
    box: dict | None = None,
    pil_img: Image.Image | None = None,
) -> dict:
    """
    Classify the species visible in an image using SpeciesNetClassifier.

    Args:
        image_bytes: Raw image bytes (JPEG/PNG/etc.), or
        pil_img: Pre-loaded PIL Image instance to prevent re-decoding.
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

    with torch.inference_mode():
        # Load image if not already provided
        if pil_img is not None:
            img = pil_img.copy()
        elif image_bytes is not None:
            img = Image.open(io.BytesIO(image_bytes), formats=ALLOWED_PIL_FORMATS).convert("RGB")
        else:
            raise ValueError("Either image_bytes or pil_img must be provided.")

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


def analyze_image(image_bytes: bytes) -> dict:
    """
    High-performance unified single-hop analysis pipeline.
    Runs MegaDetector V6 detection, evaluates human/vehicle presence,
    and if an animal is detected, automatically crops the image to the
    highest-confidence animal region and classifies it via SpeciesNet in a single pass.

    Eliminates redundant HTTP transfers and duplicate image decoding.
    """
    start_time = time.perf_counter()
    with torch.inference_mode():
        # Step 1: Detect animals & human activity
        detection_result = detect_animals(image_bytes)

        # Step 2: Classify if animal detected
        classification_result = None
        if detection_result.get("animal_detected"):
            animal_boxes = [b for b in detection_result["boxes"] if b.get("category") == "animal"]
            candidate_boxes = animal_boxes if animal_boxes else detection_result["boxes"]
            best_box = max(candidate_boxes, key=lambda b: b["confidence"]) if candidate_boxes else None

            classification_result = classify_species(image_bytes=image_bytes, box=best_box)

        elapsed_ms = round((time.perf_counter() - start_time) * 1000, 2)

        return {
            "animal_detected": detection_result["animal_detected"],
            "max_confidence": detection_result["max_confidence"],
            "boxes": detection_result["boxes"],
            "human_activity": detection_result.get("human_activity"),
            "classification": classification_result,
        "inference_time_ms": elapsed_ms,
        "model_info": get_model_info(),
    }
