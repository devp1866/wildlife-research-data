from fastapi import FastAPI

app = FastAPI(title="Wildlife Research ML Service")

@app.get("/health")
def health_check():
    return {"status": "ok"}
