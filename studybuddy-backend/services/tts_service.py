"""TTS service - Groq text-to-speech using Canopy Labs Orpheus"""
import httpx

from config import GROQ_API_KEY

TTS_URL = "https://api.groq.com/openai/v1/audio/speech"
TTS_MODEL = "canopylabs/orpheus-v1-english"
TTS_VOICE = "autumn"  # Valid voices: autumn, diana, hannah, austin, daniel, ...
MAX_TTS_CHARS = 1200


def text_to_speech(text: str) -> bytes:
    """Convert text to speech using Groq Orpheus TTS. Returns WAV audio bytes."""
    if not GROQ_API_KEY:
        raise RuntimeError("GROQ_API_KEY is not set for TTS")

    cleaned = (text or "").strip()
    if not cleaned:
        raise ValueError("TTS text is empty")

    if len(cleaned) > MAX_TTS_CHARS:
        cleaned = cleaned[:MAX_TTS_CHARS]

    headers = {
        "Authorization": f"Bearer {GROQ_API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": TTS_MODEL,
        "input": cleaned,
        "voice": TTS_VOICE,
        "response_format": "wav",
    }

    with httpx.Client() as client:
        response = client.post(
            TTS_URL,
            json=payload,
            headers=headers,
            timeout=30.0,
        )
        try:
            response.raise_for_status()
        except httpx.HTTPStatusError as exc:
            detail = response.text.strip() or "TTS request failed"
            raise RuntimeError(detail) from exc

    return response.content
