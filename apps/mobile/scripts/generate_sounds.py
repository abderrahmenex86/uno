#!/usr/bin/env python3
"""Generate the short synthesized game sound effects.

Deterministic and re-runnable, using only the Python standard library.
Each cue is a small mono 16-bit PCM WAV rendered from short sine-note
segments with a soft attack/release envelope so the blips do not click.
"""

from __future__ import annotations

import math
import struct
import wave
from pathlib import Path

MOBILE_ROOT = Path(__file__).resolve().parent.parent
SOUNDS_DIR = MOBILE_ROOT / "assets" / "sounds"

SAMPLE_RATE = 22_050
SAMPLE_WIDTH = 2
CHANNELS = 1
PEAK = 0.72
ATTACK_SECONDS = 0.004
RELEASE_SECONDS = 0.018

Note = tuple[float, float]


def render_cue(
    notes: list[Note],
    *,
    harmonic: float = 0.18,
) -> bytes:
    """Render a sequence of (frequency Hz, duration s) notes to PCM bytes."""
    frames: list[int] = []
    for frequency, duration in notes:
        count = max(1, round(duration * SAMPLE_RATE))
        for index in range(count):
            t = index / SAMPLE_RATE
            attack = min(1.0, index / (ATTACK_SECONDS * SAMPLE_RATE))
            release = min(
                1.0,
                (count - 1 - index) / (RELEASE_SECONDS * SAMPLE_RATE),
            )
            envelope = max(0.0, min(attack, release))
            tone = math.sin(2.0 * math.pi * frequency * t)
            overtone = math.sin(4.0 * math.pi * frequency * t)
            value = (tone + harmonic * overtone) * envelope * PEAK
            clamped = max(-1.0, min(1.0, value))
            frames.append(round(clamped * 32_767))
    return struct.pack(f"<{len(frames)}h", *frames)


SOUNDS: dict[str, list[Note]] = {
    "select": [(1046.50, 0.075)],
    "play": [(523.25, 0.05), (783.99, 0.08)],
    "draw": [(659.25, 0.05), (440.00, 0.07)],
    "turn": [(659.25, 0.08), (987.77, 0.12)],
    "uno": [(523.25, 0.07), (659.25, 0.07), (783.99, 0.14)],
    "win": [
        (523.25, 0.07),
        (659.25, 0.07),
        (783.99, 0.07),
        (1046.50, 0.13),
    ],
    "warning": [(220.00, 0.10), (196.00, 0.14)],
}

MIN_DURATION_SECONDS = 0.06
MAX_DURATION_SECONDS = 0.35


def write_cue(name: str, notes: list[Note]) -> Path:
    path = SOUNDS_DIR / f"{name}.wav"
    pcm = render_cue(notes)
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(CHANNELS)
        wav.setsampwidth(SAMPLE_WIDTH)
        wav.setframerate(SAMPLE_RATE)
        wav.writeframes(pcm)
    return path


def verify(path: Path) -> None:
    raw = path.read_bytes()
    if len(raw) < 44 or raw[:4] != b"RIFF" or raw[8:12] != b"WAVE":
        raise AssertionError(f"{path.name}: invalid RIFF/WAVE header")
    with wave.open(str(path), "rb") as wav:
        if wav.getnchannels() != CHANNELS:
            raise AssertionError(
                f"{path.name}: expected {CHANNELS} channel, got {wav.getnchannels()}"
            )
        if wav.getsampwidth() != SAMPLE_WIDTH:
            raise AssertionError(
                f"{path.name}: expected 16-bit PCM, got {wav.getsampwidth() * 8}-bit"
            )
        if wav.getframerate() != SAMPLE_RATE:
            raise AssertionError(
                f"{path.name}: expected {SAMPLE_RATE} Hz, got {wav.getframerate()}"
            )
        if wav.getcomptype() != "NONE":
            raise AssertionError(f"{path.name}: expected uncompressed PCM")
        frames = wav.getnframes()
        duration = frames / SAMPLE_RATE
        if not MIN_DURATION_SECONDS <= duration <= MAX_DURATION_SECONDS:
            raise AssertionError(
                f"{path.name}: duration {duration:.3f}s outside "
                f"{MIN_DURATION_SECONDS:.2f}-{MAX_DURATION_SECONDS:.2f}s"
            )
        if frames == 0:
            raise AssertionError(f"{path.name}: no audio frames")
        print(
            f"{path.name}: {duration:.3f}s, {frames} frames, "
            f"{path.stat().st_size} bytes"
        )


def main() -> None:
    SOUNDS_DIR.mkdir(parents=True, exist_ok=True)
    for name, notes in SOUNDS.items():
        verify(write_cue(name, notes))


if __name__ == "__main__":
    main()
