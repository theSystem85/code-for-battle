#!/usr/bin/env python3
"""Original synthetic audio textures for the fictional game's UI and map ambience.
No external audio, models, physical or weapon simulation. Uses NumPy/SciPy/libsndfile.
Run from the repository root with the local AI Lab audio Python environment.
"""
from pathlib import Path
import hashlib
import json
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly, lfilter

SR = 44100
OUT = Path('public/sound')
SEED = 241223
rng = np.random.default_rng(SEED)


def texture(seconds, low, high):
    n = round(SR * seconds)
    f = np.fft.rfftfreq(n, 1 / SR)
    # Smooth frequency profile; periodic FFT gives an intrinsically loopable texture.
    profile = (f / np.maximum(f + low, 1))**2 / (1 + (f / high)**2)
    z = np.fft.rfft(rng.standard_normal(n)) * profile
    x = np.fft.irfft(z, n=n)
    return x / max(np.std(x), 1e-8)


def fade(x, attack, release):
    y = x.copy()
    a, r = round(SR * attack), round(SR * release)
    y[:a] *= np.sin(np.linspace(0, np.pi / 2, a))**2
    y[-r:] *= np.cos(np.linspace(0, np.pi / 2, r))**2
    return y


def ambience():
    seconds = 4.0
    n = round(SR * seconds)
    t = np.arange(n) / SR
    body = texture(seconds, 75, 550) * .55 + texture(seconds, 320, 2200) * .3
    wobble = 0.8 + .1 * np.sin(2*np.pi*1.5*t) + .1*np.cos(2*np.pi*.75*t)
    x = body * wobble
    # Sparse stylized crackle, circular placement for a seamless decorative loop.
    for _ in range(32):
        start = rng.integers(n)
        size = rng.integers(round(.008*SR), round(.035*SR))
        u = np.arange(size)/SR
        pulse = rng.standard_normal(size) * np.exp(-u/.006) * np.sin(np.pi*np.minimum(1, u/.003)/2)
        x[(start + np.arange(size)) % n] += rng.uniform(.14, .45)*pulse
    return x


def cue():
    seconds = .86
    t = np.arange(round(seconds*SR))/SR
    # Theatrical rising swoosh with a gently rounded start, descending tail.
    x = .7 * texture(seconds, 100, 800) + .25 * texture(seconds, 300, 2400)
    env = (1 - np.exp(-t/.04)) * np.exp(-t/.26)
    return fade(x*env, .012, .15)


def peak(x):
    return float(np.max(np.abs(resample_poly(x, 4, 1, axis=0))))


def encode(filename, x, target_rms, loop):
    x -= np.mean(x)
    x *= min(target_rms / max(np.sqrt(np.mean(x*x)),1e-8), .76/max(peak(x),1e-8))
    path = OUT / filename
    sf.write(path, x.astype(np.float32), SR, format='MP3', subtype='MPEG_LAYER_III', bitrate_mode='CONSTANT', compression_level=.65)
    y, sr = sf.read(path, dtype='float32')
    pk = peak(y)
    if pk > .89:
        x *= .84/pk
        sf.write(path, x.astype(np.float32), SR, format='MP3', subtype='MPEG_LAYER_III', bitrate_mode='CONSTANT', compression_level=.65)
        y, sr = sf.read(path, dtype='float32')
    assert sr == SR and sf.info(path).format == 'MP3' and np.isfinite(y).all() and peak(y) <= .891
    result = {'file': filename, 'bytes': path.stat().st_size, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
              'duration_seconds': len(y)/sr, 'rate': sr, 'channels': 1,
              'rms_dbfs': round(float(20*np.log10(np.sqrt(np.mean(y*y)))),2),
              'estimated_true_peak_dbtp': round(float(20*np.log10(peak(y))),2), 'loop': loop}
    if loop:
        result['seam_to_p95_step'] = round(float(abs(y[0]-y[-1])/max(np.percentile(abs(np.diff(y)),95),1e-8)),3)
    return result


if __name__ == '__main__':
    results = [encode('zippoFireAmbience.mp3', ambience(), .12, True), encode('zippoFireCue.mp3', cue(), .13, False)]
    print(json.dumps(results, indent=2))
