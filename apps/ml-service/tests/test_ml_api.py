"""Unit tests for FastAPI ML service (models mocked; opt-in slow test excluded by default)."""

import io
import os

import pytest
from fastapi.testclient import TestClient
from PIL import Image


def _make_jpeg_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (32, 32), (34, 139, 34)).save(buf, format="JPEG")
    return buf.getvalue()


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("ENV", "test")
    monkeypatch.setenv("ML_SERVICE_API_KEY", "test-internal-secret")
    from app import main
    return TestClient(main.app)


def test_health_endpoint_is_public(client):
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert "recommended_concurrency" in body
    assert "device" in body


def test_internal_auth_rejects_missing_or_wrong_key(client):
    jpeg = _make_jpeg_bytes()
    res_missing = client.post("/detect", files={"file": ("a.jpg", jpeg, "image/jpeg")})
    assert res_missing.status_code == 401

    res_wrong = client.post(
        "/detect",
        files={"file": ("a.jpg", jpeg, "image/jpeg")},
        headers={"X-Internal-API-Key": "wrong-key"},
    )
    assert res_wrong.status_code == 401


def test_detect_and_analyze_return_model_info(client, monkeypatch):
    fake_model_info = {
        "detector": {"name": "MegaDetector/MDV6-yolov10-e", "version": "1.3.0", "weights_sha256": None},
        "classifier": {"name": "SpeciesNet", "version": "5.0.5"},
    }

    monkeypatch.setattr(
        "app.routers.detect.detect_animals",
        lambda _b: {"animal_detected": True, "max_confidence": 0.91, "boxes": [], "human_activity": None},
    )
    monkeypatch.setattr(
        "app.routers.detect.analyze_image",
        lambda _b: {
            "animal_detected": True,
            "max_confidence": 0.91,
            "boxes": [],
            "human_activity": None,
            "classification": {"species": "Panthera tigris", "confidence": 0.89, "top5": []},
            "inference_time_ms": 12.3,
            "model_info": fake_model_info,
        },
    )
    monkeypatch.setattr("app.routers.detect.get_model_info", lambda: fake_model_info)

    headers = {"X-Internal-API-Key": "test-internal-secret"}
    jpeg = _make_jpeg_bytes()

    det = client.post("/detect", files={"file": ("a.jpg", jpeg, "image/jpeg")}, headers=headers)
    assert det.status_code == 200
    assert det.json()["model_info"]["detector"]["name"] == "MegaDetector/MDV6-yolov10-e"

    ana = client.post("/analyze", files={"file": ("a.jpg", jpeg, "image/jpeg")}, headers=headers)
    assert ana.status_code == 200
    assert ana.json()["classification"]["species"] == "Panthera tigris"
    assert ana.json()["model_info"]["classifier"]["name"] == "SpeciesNet"


def test_rejects_unsupported_mime_type(client):
    res = client.post(
        "/detect",
        files={"file": ("evil.txt", b"hello", "text/plain")},
        headers={"X-Internal-API-Key": "test-internal-secret"},
    )
    assert res.status_code == 422


def test_production_startup_refuses_missing_api_key(monkeypatch):
    monkeypatch.setenv("ENV", "production")
    monkeypatch.delenv("ML_SERVICE_API_KEY", raising=False)
    monkeypatch.delenv("API_KEY", raising=False)
    from app import main

    with pytest.raises(RuntimeError, match="ML_SERVICE_API_KEY"):
        main.assert_startup_config()


@pytest.mark.slow
def test_real_models_analyze_smoke():
    """Opt-in slow test: run with `pytest -m slow` when model weights are downloaded."""
    os.environ.setdefault("ENV", "test")
    from app.services.inference import analyze_image

    out = analyze_image(_make_jpeg_bytes())
    assert "animal_detected" in out
    assert "model_info" in out
