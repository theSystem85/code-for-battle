#!/usr/bin/env python3
"""Render new original fictional English unit callouts using installed Qwen3 VoiceDesign.
No reference recording, cloned voice, network service, or pretrained weights shipped.
Run from repository root with local MLX audio environment, only when GPU is available.
"""
import os
import time
import resource
import json
from pathlib import Path
import hashlib

os.environ.setdefault('HF_HUB_CACHE', '/opt/ai-lab/models/hf/hub')
os.environ.setdefault('HF_HUB_OFFLINE', '1')
import numpy as np
import soundfile as sf
import mlx.core as mx
from mlx_audio.tts.utils import load_model
from scipy.signal import resample_poly, butter, sosfiltfilt

MODEL = 'mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16'
REV = '7d3824abff87e49756bb0f83fb5411de75d160c4'
SEED = 241223
ROLE = ('Original fictional game radio operator, adult male, confident and calm, mid-low pitch, '
        'dry clear American English, concise natural delivery, close microphone, no background ambience or music; '
        'do not imitate any particular person.')
LINES = {'zippoReady': 'Zippo ready.', 'zippoSelect': 'Zippo standing by.',
         'zippoMove': 'Copy. Moving out.', 'zippoAcknowledge': 'Acknowledged.'}
OUT = Path('public/sound')
RATE = 44100
RAW = Path('/tmp/cfb-zippo-audio-raw')


def oversampled_peak(x):
    return float(np.max(np.abs(resample_poly(x, 4, 1))))


def render():
    t0 = time.time()
    model_path = Path(os.environ['HF_HUB_CACHE']) / 'models--mlx-community--Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16' / 'snapshots' / REV
    if not model_path.is_dir():
        raise RuntimeError('Pinned offline model unavailable; do not download automatically')
    model = load_model(str(model_path))
    print('MODEL_LOAD_SECONDS', round(time.time() - t0, 3), flush=True)
    sr = getattr(model, 'sample_rate', 24000)
    RAW.mkdir(exist_ok=True)
    results = []
    for key, line in LINES.items():
        t1 = time.time()
        mx.random.seed(SEED)
        np.random.seed(SEED)
        clips = list(model.generate_voice_design(text=line, language='English', instruct=ROLE))
        a = np.concatenate([np.asarray(c.audio).reshape(-1) for c in clips]).astype(np.float32)
        assert len(a) > int(sr*.25) and np.isfinite(a).all()
        sf.write(RAW / (key + '.wav'), a, sr)
        # Clean and trim only the synthetic result; no source recordings used.
        a = sosfiltfilt(butter(2, 75, 'highpass', fs=sr, output='sos'), a).astype(np.float32)
        active = np.where(np.abs(a) > max(.003, np.max(np.abs(a))*.025))[0]
        if len(active):
            a = a[max(0, active[0]-round(.045*sr)):min(len(a), active[-1]+round(.09*sr))]
        import math
        gcd = math.gcd(sr, RATE)
        a = resample_poly(a, RATE//gcd, sr//gcd).astype(np.float32)
        n = min(round(.01*RATE), len(a)//4)
        a[:n] *= np.linspace(0, 1, n)
        a[-n:] *= np.linspace(1, 0, n)
        a *= min(.12 / max(float(np.sqrt(np.mean(a*a))), 1e-8), .78 / max(oversampled_peak(a), 1e-8))
        file = OUT / (key + '.mp3')
        sf.write(file, a, RATE, format='MP3', subtype='MPEG_LAYER_III', bitrate_mode='CONSTANT', compression_level=.65)
        y, rr = sf.read(file, dtype='float32')
        pk = oversampled_peak(y)
        if pk > .891:
            a *= .84/pk
            sf.write(file, a, RATE, format='MP3', subtype='MPEG_LAYER_III', bitrate_mode='CONSTANT', compression_level=.65)
            y, rr = sf.read(file, dtype='float32')
        assert rr == RATE and sf.info(file).format == 'MP3' and np.isfinite(y).all() and oversampled_peak(y) <= .891
        record = {'file': file.name, 'text': line, 'instruct': ROLE, 'model': MODEL, 'revision': REV,
                  'seed': SEED, 'sha256': hashlib.sha256(file.read_bytes()).hexdigest(),
                  'bytes': file.stat().st_size, 'duration_seconds': len(y)/rr,
                  'rate': rr, 'channels': 1, 'rms_dbfs': round(float(20*np.log10(np.sqrt(np.mean(y*y)))),2),
                  'estimated_true_peak_dbtp': round(float(20*np.log10(oversampled_peak(y))),2),
                  'elapsed': round(time.time()-t1, 3)}
        results.append(record); print(json.dumps(record), flush=True)
    print('METRICS', json.dumps({'mlx_peak_gb': round(mx.get_peak_memory()/1e9,2), 'max_rss_gb': round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1e9,2)}))
    (RAW / 'voice-qa.json').write_text(json.dumps(results, indent=2)+'\n')


if __name__ == '__main__':
    render()
