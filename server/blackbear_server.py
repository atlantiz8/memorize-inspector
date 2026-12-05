"""Optional Self-Hosted Companion Server for OpenFormosa BlackBear-ASR.

Allows your GitHub Pages Memorize Inspector app to use your own GPU/CPU box
with zero Hugging Face Space rate limits.

Setup:
  1. git clone https://github.com/OpenFormosa/blackbear-asr && pip install -e ./blackbear-asr
  2. pip install -r server/requirements.txt
  3. HF_TOKEN=hf_xxx python server/blackbear_server.py
"""
from __future__ import annotations

import io
import os
import tempfile
from typing import Optional

import numpy as np
import uvicorn
from fastapi import FastAPI, File, Form, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from blackbear_ice.api import BlackBearASR, SAMPLE_RATE, load_audio

MODEL_ID = os.environ.get("BLACKBEAR_MODEL", "OpenFormosa/blackbear-asr")
DEVICE = os.environ.get("BLACKBEAR_DEVICE")  # None = auto ('cuda' if available else 'cpu')
HF_TOKEN = os.environ.get("HF_TOKEN")
PORT = int(os.environ.get("PORT", "8000"))

print(f"[BlackBear-Server] Loading {MODEL_ID} ...")
asr = BlackBearASR.from_pretrained(MODEL_ID, device=DEVICE, token=HF_TOKEN)
print(f"[BlackBear-Server] Ready on device={asr.device}")

app = FastAPI(title="Memorize Inspector - BlackBear-ASR Companion Server")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_ID, "device": str(asr.device)}


@app.post("/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    language: str = Form("zh"),
    hotwords: Optional[str] = Form(None),
    punctuation: bool = Form(False),
):
    raw_bytes = await file.read()
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp.write(raw_bytes)
        tmp_path = tmp.name

    try:
        words = [w.strip() for w in (hotwords or "").split(",") if w.strip()]
        text = asr.transcribe(
            tmp_path,
            language=language,
            hotwords=words or None,
            punctuation=punctuation,
        )
        return {"text": text}
    finally:
        try:
            os.remove(tmp_path)
        except OSError:
            pass


@app.websocket("/ws/stream")
async def ws_stream(ws: WebSocket):
    """Real-time 16kHz int16 PCM WebSocket streaming endpoint (0.64s updates)."""
    await ws.accept()
    buf_chunks: list[np.ndarray] = []

    try:
        while True:
            msg = await ws.receive()
            if "bytes" in msg and msg["bytes"]:
                pcm = np.frombuffer(msg["bytes"], dtype=np.int16)
                buf_chunks.append(pcm)
                full = np.concatenate(buf_chunks)
                last_ev = None
                for ev in asr.stream(full, sample_rate=SAMPLE_RATE, language="zh"):
                    last_ev = ev
                if last_ev:
                    await ws.send_json(last_ev)
            elif "text" in msg and msg["text"] == "FLUSH":
                if buf_chunks:
                    full = np.concatenate(buf_chunks)
                    final_text = asr.transcribe(full, sample_rate=SAMPLE_RATE, language="zh", punctuation=False)
                    await ws.send_json({"committed": final_text, "partial": "", "final": final_text})
                buf_chunks.clear()
    except WebSocketDisconnect:
        pass


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=PORT)
