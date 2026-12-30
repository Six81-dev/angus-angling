"""Turns the raw clips in scripts/source/audio into the game files in public/audio.

Trims lead-in silence (so sounds land on time), evens out levels, and pads loops.
Needs ffmpeg and numpy. Run from the repo root: python3 scripts/prepare_audio.py
"""
import glob
import os
import subprocess

import numpy as np

SR = 44100
SRC, OUT = 'scripts/source/audio', 'public/audio'
LOOP_PAD = 0.12  # keep equal to LOOP_PAD in SoundBank.ts
RENAME = {'rock_knock_2': 'rock_knock'}
# Seconds to keep, measured from the trimmed start
KEEP = {'rock_knock': 0.2, 'headshake_1': 0.42, 'headshake_2': 0.42, 'sinker_tick_2': 0.12, 'hookset': 0.6}
# Take this steady part and crossfade it into a loop: (start, end, fade)
RELOOP = {'lure_blade': (0.4, 2.0, 0.3)}


def db(v):
    return 10 ** (v / 20)


def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)


def envelope(x, ms):
    n = int(SR * ms / 1000)
    return np.sqrt(np.convolve((x ** 2).mean(1), np.ones(n) / n, 'same'))


def save(x, path, channels, rate):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-i', '-', '-ac', str(channels),
                    '-c:a', 'libmp3lame', '-b:a', rate, '-map_metadata', '-1', path],
                   input=x.astype(np.float32).tobytes(), check=True)


for path in sorted(glob.glob(f'{SRC}/*.mp3')):
    name = os.path.basename(path)[:-4]
    name = RENAME.get(name, name)
    x = load(path)
    loop = name.startswith(('amb_', 'lure_')) and not name.startswith('lure_dart')
    if loop:
        if name in RELOOP:
            a, b, fade = (int(v * SR) for v in RELOOP[name])
            x = x[a:b].copy()
            w = np.sqrt(np.linspace(0, 1, fade))[:, None]
            x[:fade] = x[:fade] * w + x[-fade:] * w[::-1]
            x = x[:-fade]
        x -= x.mean(0)
        g = db(-27) / np.sqrt((x ** 2).mean())
        x = x * g
        # Round off rare spikes instead of holding the whole loop down
        x = np.tanh(x / 0.7) * 0.7
        pad = int(LOOP_PAD * SR)
        print(f'{name:16s} loop {len(x) / SR:.5f}')
        save(np.concatenate([x[-pad:], x, x[:pad]]), f'{OUT}/{name}.mp3', 2 if name.startswith('amb_') else 1, '112k' if name.startswith('amb_') else '80k')
        continue
    env = envelope(x, 4)
    loud = np.flatnonzero(env > env.max() * db(-28))
    start = max(0, loud[0] - int(0.006 * SR))
    end = min(len(x), np.flatnonzero(env > env.max() * db(-46))[-1] + int(0.05 * SR))
    if name in KEEP:
        end = min(end, start + int(KEEP[name] * SR))
    x = x[start:end].copy()
    fi, fo = int(0.004 * SR), min(len(x) // 4, int(0.15 * SR))
    x[:fi] *= np.linspace(0, 1, fi)[:, None]
    x[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 2
    # Same perceived level for all: match the loudest 120 ms, within reason for spiky clips
    g = min(db(-13) / envelope(x, 120).max(), 1.5 / np.abs(x).max())
    x = np.tanh(x * g / 0.95) * 0.95
    print(f'{name:16s} {len(x) / SR:.2f}s  cut {start / SR * 1000:4.0f} ms  gain {20 * np.log10(g):+5.1f} dB')
    save(x, f'{OUT}/{name}.mp3', 1, '96k')
