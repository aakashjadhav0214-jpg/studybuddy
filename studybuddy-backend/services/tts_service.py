"""TTS service - Fast high-quality neural text-to-speech using Edge-TTS"""
import io
import logging
import edge_tts

logger = logging.getLogger(__name__)

DEFAULT_VOICE = "en-US-JennyNeural"
MAX_TTS_CHARS = 1200


async def text_to_speech_async(text: str, voice: str = DEFAULT_VOICE) -> tuple[bytes, str]:
    """Convert text to speech asynchronously using Edge-TTS. Returns (audio_bytes, media_type)."""
    cleaned = (text or "").strip()
    if not cleaned:
        raise ValueError("TTS text is empty")

    if len(cleaned) > MAX_TTS_CHARS:
        cleaned = cleaned[:MAX_TTS_CHARS]

    communicate = edge_tts.Communicate(cleaned, voice)
    audio_stream = io.BytesIO()
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio":
            audio_stream.write(chunk["data"])

    audio_bytes = audio_stream.getvalue()
    if not audio_bytes:
        raise RuntimeError("Edge-TTS returned no audio data")

    return audio_bytes, "audio/mpeg"


def text_to_speech(text: str) -> bytes:
    """Synchronous wrapper for text_to_speech returning audio bytes."""
    import asyncio
    try:
        loop = asyncio.get_event_loop()
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)

    if loop.is_running():
        import concurrent.futures
        with concurrent.futures.ThreadPoolExecutor() as pool:
            audio_bytes, _ = pool.submit(lambda: asyncio.run(text_to_speech_async(text))).result()
            return audio_bytes
    else:
        audio_bytes, _ = loop.run_until_complete(text_to_speech_async(text))
        return audio_bytes

