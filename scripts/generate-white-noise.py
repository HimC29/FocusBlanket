#!/usr/bin/env python3
"""Generate assets/audio/white-noise.wav: a seamless 10s rain-like loop in a big room.

Stdlib only. Run from the project root:

    python3 scripts/generate-white-noise.py

Pipeline per channel: pink noise -> shaping -> patter envelope -> room
reverb -> tiny swell -> gentle leveling (slow dips pulled toward the
mean) -> equal-power loop crossfade -> RMS normalization.
"""

import math
import random
import struct
import wave
from pathlib import Path

SAMPLE_RATE = 44100
DURATION_SECONDS = 10
CROSSFADE_SECONDS = 1.0
PINK_ROWS = 16
TOP_CUTOFF_HZ = 6500.0
BOTTOM_CUTOFF_HZ = 40.0
PATTER_RATE_HZ = 900.0
PATTER_TAU_SECONDS = 0.045
PATTER_DEPTH = 0.14
REVERB_SCALE = 1.25
REVERB_WET = 0.8
REVERB_FEEDBACK = 0.88
REVERB_DAMP = 0.42
SWELL_DEPTH = 0.03
SWELL_CUTOFF_HZ = 0.2
LEVEL_MIN_GAIN = 0.90
LEVEL_MAX_GAIN = 1.30
RMS_TARGET = 0.10
PEAK_MAX = 0.89
SEED = 12345

OUTPUT = Path(__file__).resolve().parent.parent / "assets" / "audio" / "white-noise.wav"


def one_pole_lowpass(samples, cutoff_hz):
    alpha = 1.0 - math.exp(-2.0 * math.pi * cutoff_hz / SAMPLE_RATE)
    out = []
    y = 0.0
    for x in samples:
        y += alpha * (x - y)
        out.append(y)
    return out


def rms(samples):
    return math.sqrt(sum(s * s for s in samples) / len(samples))


def biquad_lowpass_coeffs(cutoff_hz, q=0.7071):
    """RBJ biquad low-pass coefficients, normalized so a0 == 1."""
    w0 = 2.0 * math.pi * cutoff_hz / SAMPLE_RATE
    alpha = math.sin(w0) / (2.0 * q)
    cos_w0 = math.cos(w0)
    b0 = (1.0 - cos_w0) / 2.0
    b1 = 1.0 - cos_w0
    b2 = (1.0 - cos_w0) / 2.0
    a0 = 1.0 + alpha
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha
    return b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0


def biquad_highpass_coeffs(cutoff_hz, q=0.7071):
    """RBJ biquad high-pass coefficients, normalized so a0 == 1."""
    w0 = 2.0 * math.pi * cutoff_hz / SAMPLE_RATE
    alpha = math.sin(w0) / (2.0 * q)
    cos_w0 = math.cos(w0)
    b0 = (1.0 + cos_w0) / 2.0
    b1 = -(1.0 + cos_w0)
    b2 = (1.0 + cos_w0) / 2.0
    a0 = 1.0 + alpha
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha
    return b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0


def apply_biquad(samples, coeffs):
    b0, b1, b2, a1, a2 = coeffs
    x1 = x2 = y1 = y2 = 0.0
    out = []
    for x in samples:
        y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out.append(y)
        x2, x1 = x1, x
        y2, y1 = y1, y
    return out


def steep_filter(samples, cutoff_hz, coeffs_fn):
    # Two cascaded biquads (24 dB/octave) for clean band edges.
    coeffs = coeffs_fn(cutoff_hz)
    return apply_biquad(apply_biquad(samples, coeffs), coeffs)


def make_pink(rng, total):
    """Pink noise (Voss-McCartney): row k refreshes every 2**k samples."""
    rows = [0.0] * PINK_ROWS
    pink = []
    for i in range(total):
        for k in range(PINK_ROWS):
            if i % (1 << k) == 0:
                rows[k] = rng.gauss(0.0, 1.0)
        pink.append(sum(rows))
    return pink


def patter_gains(rng, total):
    """Amplitude gains from overlapping decaying random impulses (patter)."""
    impulses = [0.0] * total
    events = int(PATTER_RATE_HZ * total / SAMPLE_RATE)
    for _ in range(events):
        impulses[rng.randrange(total)] += rng.random() ** 1.5
    decay = math.exp(-1.0 / (PATTER_TAU_SECONDS * SAMPLE_RATE))
    env = []
    state = 0.0
    for imp in impulses:
        state = state * decay + imp
        env.append(state)
    mean = sum(env) / total
    return [1.0 + PATTER_DEPTH * (e / mean - 1.0) for e in env]


def level_dips(samples):
    """Pull short-term loudness toward the channel RMS (gentle leveling).

    Gains come from ~93 ms block RMS, clamped to LEVEL_MIN/MAX_GAIN and
    smoothed over ~300 ms (forward then backward), then interpolated
    per sample. Slow dips are filled in; fast patter texture remains.
    """
    block = 4096
    target = rms(samples)
    raw = []
    for start in range(0, len(samples), block):
        seg = samples[start:start + block]
        r = rms(seg) if seg else target
        raw.append(min(LEVEL_MAX_GAIN, max(LEVEL_MIN_GAIN, target / r)) if r > 0 else 1.0)

    alpha = 0.35
    smooth = raw[:]
    for i in range(1, len(smooth)):
        smooth[i] = smooth[i - 1] + alpha * (smooth[i] - smooth[i - 1])
    for i in range(len(smooth) - 2, -1, -1):
        smooth[i] = smooth[i + 1] + alpha * (smooth[i] - smooth[i + 1])

    out = []
    nb = len(smooth)
    for idx, s in enumerate(samples):
        pos = min(max(idx / block - 0.5, 0.0), nb - 1)
        lo = int(math.floor(pos))
        hi = min(lo + 1, nb - 1)
        frac = pos - lo
        gain = smooth[lo] * (1.0 - frac) + smooth[hi] * frac
        out.append(s * gain)
    return out


def apply_room_reverb(samples, delay_offset):
    """Freeverb-style: 8 parallel damped combs into 2 series all-passes."""
    comb_delays = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]
    comb_delays = [int(d * REVERB_SCALE) + delay_offset for d in comb_delays]
    comb_bufs = [[0.0] * d for d in comb_delays]
    comb_idx = [0] * len(comb_delays)
    comb_state = [0.0] * len(comb_delays)

    ap_delays = [
        int(556 * REVERB_SCALE) + delay_offset,
        int(441 * REVERB_SCALE) + delay_offset,
    ]
    ap_bufs = [[0.0] * d for d in ap_delays]
    ap_idx = [0] * len(ap_delays)

    out = []
    for x in samples:
        wet = 0.0
        for c, buf in enumerate(comb_bufs):
            i = comb_idx[c]
            y = buf[i]
            comb_state[c] = y * (1.0 - REVERB_DAMP) + comb_state[c] * REVERB_DAMP
            buf[i] = x + comb_state[c] * REVERB_FEEDBACK
            comb_idx[c] = i + 1 if i + 1 < len(buf) else 0
            wet += y
        wet /= len(comb_bufs)
        for a, buf in enumerate(ap_bufs):
            i = ap_idx[a]
            y = -wet + buf[i]
            buf[i] = wet + y * 0.5
            ap_idx[a] = i + 1 if i + 1 < len(buf) else 0
            wet = y
        out.append(x + REVERB_WET * wet)
    return out


def make_channel(seed, total, delay_offset):
    coloured = make_pink(random.Random(seed), total)
    coloured = steep_filter(coloured, BOTTOM_CUTOFF_HZ, biquad_highpass_coeffs)
    coloured = steep_filter(coloured, TOP_CUTOFF_HZ, biquad_lowpass_coeffs)

    gains = patter_gains(random.Random(seed + 10), total)
    coloured = [s * g for s, g in zip(coloured, gains)]

    coloured = apply_room_reverb(coloured, delay_offset)

    swell_rng = random.Random(seed + 20)
    wander = one_pole_lowpass(
        [swell_rng.gauss(0.0, 1.0) for _ in range(total)], SWELL_CUTOFF_HZ
    )
    wander_rms = rms(wander)
    coloured = [
        s * (1.0 + SWELL_DEPTH * (w / wander_rms))
        for s, w in zip(coloured, wander)
    ]
    return level_dips(coloured)


def main():
    n = SAMPLE_RATE * DURATION_SECONDS
    xf = int(SAMPLE_RATE * CROSSFADE_SECONDS)
    total = n + xf

    # Independent left/right channels; right reverb offset for decorrelation.
    channels = [
        make_channel(SEED, total, delay_offset=0),
        make_channel(SEED + 100, total, delay_offset=47),
    ]

    # Equal-power crossfade of the overhang into the head, per channel:
    # out[0] is the natural continuation (samples[n]), fading into samples[0:xf].
    # sin/cos gains keep total power constant (sin^2 + cos^2 == 1).
    looped = []
    for ch in channels:
        out = ch[:n]
        for i in range(xf):
            t = i / xf
            fade_in = math.sin(t * math.pi / 2.0)
            fade_out = math.cos(t * math.pi / 2.0)
            out[i] = ch[i] * fade_in + ch[n + i] * fade_out
        looped.append(out)

    # Sanity-check each channel's loop seam.
    for out in looped:
        seam_step = abs(out[-1] - out[0])
        typical_step = sum(
            abs(out[i] - out[i + 1]) for i in range(0, n - 1, 997)
        ) / (n // 997)
        assert seam_step < 3 * typical_step, (seam_step, typical_step)

    # Joint RMS normalization (same scale both channels), peak-capped.
    all_samples = looped[0] + looped[1]
    scale = RMS_TARGET / rms(all_samples)
    peak = max(abs(s) for s in all_samples) * scale
    if peak > PEAK_MAX:
        scale *= PEAK_MAX / peak

    interleaved = []
    for left, right in zip(looped[0], looped[1]):
        interleaved.append(int(max(-1.0, min(1.0, left * scale)) * 32767))
        interleaved.append(int(max(-1.0, min(1.0, right * scale)) * 32767))
    frames = struct.pack(f"<{len(interleaved)}h", *interleaved)

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUTPUT), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(frames)

    final_rms = rms([s * scale for s in all_samples])
    print(f"Wrote {OUTPUT} ({OUTPUT.stat().st_size} bytes)")
    print(f"  {DURATION_SECONDS}s stereo {SAMPLE_RATE} Hz, rain-like in a big room, RMS {final_rms:.3f}")


if __name__ == "__main__":
    main()