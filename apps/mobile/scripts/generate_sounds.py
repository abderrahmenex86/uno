#!/usr/bin/env python3
"""Generate the short card-table foley game sound effects.

Deterministic and re-runnable, using only the Python standard library.
Each cue is a small mono 16-bit PCM WAV built from filtered-noise card
swooshes, soft card taps/table thumps, and light chimes where useful.
"""

from __future__ import annotations

import math
import random
import struct
import wave
from pathlib import Path
from typing import Callable

MOBILE_ROOT = Path(__file__).resolve().parent.parent
SOUNDS_DIR = MOBILE_ROOT / "assets" / "sounds"

SAMPLE_RATE = 22_050
SAMPLE_WIDTH = 2
CHANNELS = 1
TARGET_PEAK = 0.82

MIN_DURATION_SECONDS = 0.06
MAX_DURATION_SECONDS = 0.60


def count(duration: float) -> int:
    return max(1, round(duration * SAMPLE_RATE))


def smoothstep(value: float) -> float:
    x = max(0.0, min(1.0, value))
    return x * x * (3.0 - 2.0 * x)


def add(
    mix: list[float],
    samples: list[float],
    *,
    start_s: float = 0.0,
    gain: float = 1.0,
    attack_s: float = 0.003,
    release_s: float = 0.03,
) -> None:
    start = round(start_s * SAMPLE_RATE)
    length = min(len(samples), len(mix) - start)
    if length <= 0:
        return
    attack = max(1.0, attack_s * SAMPLE_RATE)
    release = max(1.0, release_s * SAMPLE_RATE)
    for index in range(length):
        envelope = smoothstep(index / attack) * smoothstep(
            (length - 1 - index) / release
        )
        mix[start + index] += samples[index] * gain * envelope


def swoosh(
    duration: float,
    start_hz: float,
    peak_hz: float,
    end_hz: float,
    *,
    peak_pos: float = 0.42,
    q: float = 0.8,
    seed: int = 1,
) -> list[float]:
    """Filtered-noise whoosh whose band sweeps up through peak_hz and back."""
    rng = random.Random(seed)
    total = count(duration)
    low = 0.0
    band = 0.0
    out: list[float] = []
    for index in range(total):
        progress = index / max(1, total - 1)
        if progress < peak_pos:
            cutoff = start_hz * (peak_hz / start_hz) ** (progress / peak_pos)
        else:
            cutoff = peak_hz * (
                (end_hz / peak_hz) ** ((progress - peak_pos) / (1.0 - peak_pos))
            )
        cutoff = max(60.0, min(cutoff, SAMPLE_RATE * 0.18))
        f = 2.0 * math.sin(math.pi * cutoff / SAMPLE_RATE)
        raw = rng.uniform(-1.0, 1.0)
        high = raw - low - q * band
        band += f * high
        low += f * band
        out.append(band)
    return out


def card_tap(
    duration: float,
    thump_hz: float,
    *,
    noise: float = 0.55,
    decay: float = 55.0,
    seed: int = 1,
) -> list[float]:
    """A soft card-on-table slap: short low thump plus low-passed noise."""
    rng = random.Random(seed)
    total = count(duration)
    out: list[float] = []
    filtered_noise = 0.0
    for index in range(total):
        t = index / SAMPLE_RATE
        thump = (
            math.sin(2.0 * math.pi * thump_hz * t) * math.exp(-decay * t)
            + 0.3
            * math.sin(4.0 * math.pi * thump_hz * t)
            * math.exp(-decay * 1.5 * t)
        )
        raw = rng.uniform(-1.0, 1.0)
        filtered_noise += 0.28 * (raw - filtered_noise)
        slap = filtered_noise * math.exp(-decay * 2.1 * t)
        out.append(thump + slap * noise)
    return out


def tone(
    duration: float,
    frequency: float,
    *,
    decay: float = 7.0,
    harmonic: float = 0.22,
) -> list[float]:
    """Soft chime note with a gentle exponential decay."""
    total = count(duration)
    out: list[float] = []
    for index in range(total):
        t = index / SAMPLE_RATE
        envelope = math.exp(-decay * t)
        value = (
            math.sin(2.0 * math.pi * frequency * t)
            + harmonic * math.sin(4.0 * math.pi * frequency * t)
            + 0.08 * math.sin(6.0 * math.pi * frequency * t)
        ) * envelope
        out.append(value)
    return out


def silence(duration: float) -> list[float]:
    return [0.0] * count(duration)


def cue_select() -> list[float]:
    mix = silence(0.09)
    # Light card flick as the card lifts out of the hand.
    add(
        mix,
        swoosh(0.075, 2600.0, 3400.0, 1200.0, peak_pos=0.25, q=0.7, seed=11),
        gain=0.65,
        attack_s=0.004,
        release_s=0.045,
    )
    add(mix, card_tap(0.03, 320.0, noise=0.35, decay=95.0, seed=12), gain=0.18)
    return mix


def cue_play() -> list[float]:
    mix = silence(0.26)
    # Quick airy swoosh from hand to pile, then a soft landing tap.
    add(
        mix,
        swoosh(0.21, 520.0, 2900.0, 900.0, peak_pos=0.36, q=0.85, seed=21),
        gain=1.0,
        attack_s=0.010,
        release_s=0.085,
    )
    add(
        mix,
        card_tap(0.075, 185.0, noise=0.75, decay=52.0, seed=22),
        start_s=0.145,
        gain=0.58,
        attack_s=0.002,
        release_s=0.025,
    )
    return mix


def cue_draw() -> list[float]:
    mix = silence(0.18)
    # Card sliding quickly off the deck with a small snap at the end.
    add(
        mix,
        swoosh(0.145, 1700.0, 3600.0, 1600.0, peak_pos=0.38, q=0.65, seed=31),
        gain=0.9,
        attack_s=0.006,
        release_s=0.065,
    )
    add(
        mix,
        card_tap(0.045, 265.0, noise=0.45, decay=80.0, seed=32),
        start_s=0.105,
        gain=0.35,
        attack_s=0.002,
        release_s=0.02,
    )
    return mix


def cue_turn() -> list[float]:
    mix = silence(0.21)
    # Two gentle card taps: understated attention cue, no musical blip.
    add(
        mix,
        card_tap(0.08, 215.0, noise=0.6, decay=62.0, seed=41),
        gain=0.62,
        attack_s=0.002,
        release_s=0.04,
    )
    add(
        mix,
        card_tap(0.10, 235.0, noise=0.55, decay=55.0, seed=42),
        start_s=0.085,
        gain=0.52,
        attack_s=0.002,
        release_s=0.05,
    )
    return mix


def cue_uno() -> list[float]:
    mix = silence(0.40)
    # Crisp card slap + quick flick + a small bright acknowledgment chime.
    add(
        mix,
        swoosh(0.11, 1300.0, 3200.0, 1300.0, peak_pos=0.35, q=0.75, seed=51),
        gain=0.55,
        attack_s=0.004,
        release_s=0.05,
    )
    add(
        mix,
        card_tap(0.11, 165.0, noise=1.0, decay=44.0, seed=52),
        start_s=0.055,
        gain=0.95,
        attack_s=0.002,
        release_s=0.045,
    )
    add(
        mix,
        tone(0.26, 880.0, decay=9.0, harmonic=0.16),
        start_s=0.09,
        gain=0.28,
        attack_s=0.004,
        release_s=0.12,
    )
    add(
        mix,
        tone(0.23, 1318.5, decay=11.0, harmonic=0.1),
        start_s=0.115,
        gain=0.18,
        attack_s=0.004,
        release_s=0.11,
    )
    return mix


def cue_win() -> list[float]:
    mix = silence(0.58)
    # Quick card riffle (a few paper flicks) into a warm ascending chime.
    for index in range(6):
        add(
            mix,
            swoosh(
                0.05,
                1500.0 + 180.0 * index,
                3000.0 + 150.0 * index,
                1100.0,
                peak_pos=0.3,
                q=0.7,
                seed=61 + index,
            ),
            start_s=0.014 * index,
            gain=0.32 - 0.015 * index,
            attack_s=0.003,
            release_s=0.03,
        )
    add(
        mix,
        tone(0.34, 523.25, decay=6.2, harmonic=0.22),
        start_s=0.12,
        gain=0.34,
        attack_s=0.006,
        release_s=0.14,
    )
    add(
        mix,
        tone(0.32, 659.25, decay=6.4, harmonic=0.2),
        start_s=0.19,
        gain=0.32,
        attack_s=0.006,
        release_s=0.14,
    )
    add(
        mix,
        tone(0.38, 783.99, decay=5.2, harmonic=0.2),
        start_s=0.26,
        gain=0.36,
        attack_s=0.006,
        release_s=0.18,
    )
    return mix


def cue_warning() -> list[float]:
    mix = silence(0.31)
    # Two low table thuds with a muted falling undertone.
    add(
        mix,
        card_tap(0.12, 150.0, noise=0.55, decay=38.0, seed=71),
        gain=0.7,
        attack_s=0.002,
        release_s=0.05,
    )
    add(
        mix,
        card_tap(0.14, 128.0, noise=0.5, decay=34.0, seed=72),
        start_s=0.11,
        gain=0.62,
        attack_s=0.002,
        release_s=0.06,
    )
    add(
        mix,
        tone(0.28, 196.0, decay=8.5, harmonic=0.12),
        start_s=0.015,
        gain=0.16,
        attack_s=0.01,
        release_s=0.14,
    )
    return mix


CUES: dict[str, Callable[[], list[float]]] = {
    "select": cue_select,
    "play": cue_play,
    "draw": cue_draw,
    "turn": cue_turn,
    "uno": cue_uno,
    "win": cue_win,
    "warning": cue_warning,
}


def normalize(frames: list[float]) -> list[int]:
    peak = max((abs(value) for value in frames), default=0.0)
    scale = TARGET_PEAK / peak if peak > 0.0 else 0.0
    total = len(frames)
    fade_in = max(1, round(0.002 * SAMPLE_RATE))
    fade_out = max(1, round(0.004 * SAMPLE_RATE))
    out: list[int] = []
    for index, value in enumerate(frames):
        edge = min(
            1.0,
            index / fade_in,
            (total - 1 - index) / fade_out,
        )
        scaled = value * scale * edge
        clamped = max(-1.0, min(1.0, scaled))
        out.append(round(clamped * 32_767))
    return out


def write_cue(name: str, render: Callable[[], list[float]]) -> Path:
    path = SOUNDS_DIR / f"{name}.wav"
    pcm_frames = normalize(render())
    pcm = struct.pack(f"<{len(pcm_frames)}h", *pcm_frames)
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
    for name, render in CUES.items():
        verify(write_cue(name, render))


if __name__ == "__main__":
    main()
