#!/usr/bin/env python3
"""Original cinematic game SFX, CPU-only, seeded layered audio textures.
Not a physical engine model. No recording, musical material or external sample.
Run from the root with AI Lab local audio Python (NumPy, libsndfile).
"""
from pathlib import Path
import hashlib, json
import numpy as np
import soundfile as sf

RATE = 44100
OUT = Path("public/sound")
rng = np.random.default_rng(20261226)

def noise(seconds, low, high):
    n = round(seconds*RATE)
    f = np.fft.rfftfreq(n, 1/RATE)
    shape = (f/np.maximum(low+f, 1))**2/(1+(f/high)**3)
    v = np.fft.irfft(np.fft.rfft(rng.standard_normal(n))*shape, n)
    return v / max(np.std(v), 1e-8)

def envelope(t, pts, vals):
    return np.interp(t, pts, vals)

def transient(t, at, duration, low=35, high=480):
    z=t-at
    env=np.where(z>=0, np.minimum(1,np.maximum(z,0)/.007)*np.exp(-np.maximum(z,0)/duration),0)
    return noise(len(t)/RATE, low, high)*env

def cue(landing=False):
    sec=6 if landing else 7
    t=np.arange(round(sec*RATE))/RATE
    if landing:
        env=envelope(t,[0,.25,1.6,3.8,4.7,5.25,5.8,6],[0,.055,.25,.82,1,.48,.12,0])
        impact=transient(t,4.85,.22)+.38*transient(t,5.06,.08,250,3500)
        air=envelope(t,[0,1.8,4.2,5.5,6],[0,.7,.38,.08,0])
    else:
        env=envelope(t,[0,.12,.48,1.15,2.1,4.15,6.1,7],[0,.45,.95,1,.83,.44,.12,0])
        impact=transient(t,.18,.23)+.4*transient(t,.37,.09,220,2900)
        air=envelope(t,[0,.5,1.8,4.7,7],[0,.4,.7,.5,0])
    low=noise(sec,19,130)
    lowmid=noise(sec,90,600)
    crack=noise(sec,460,3800)
    stereo=[]
    for channel in (-1,1):
        wobble=1+.13*np.sin(2*np.pi*(6.4*t+channel*.021))+.07*np.sin(2*np.pi*10.2*t)
        wide=noise(sec,160,1850)
        x=env*(.62*low+.37*lowmid+.22*crack)*wobble+.26*air*wide+.42*impact
        # A few short crisp micro-transients add definition without a repetitive beat.
        for at in rng.uniform(.25,sec-1,18):
            idx=int(at*RATE); n=int(.045*RATE)
            u=np.arange(n)/RATE
            x[idx:idx+n]+=rng.uniform(.035,.12)*rng.standard_normal(n)*np.exp(-u/.012)*env[idx]
        stereo.append(x)
    wave=np.stack(stereo,axis=1)
    wave-=wave.mean(axis=0)
    wave=np.tanh(.55*wave)
    wave*=.82/max(np.max(np.abs(wave)),1e-8)
    fade=round(.025*RATE)
    wave[:fade]*=np.linspace(0,1,fade)[:,None]
    wave[-fade:]*=np.linspace(1,0,fade)[:,None]
    return wave

def write(name, wave):
    path=OUT/name
    sf.write(path,wave.astype(np.float32),RATE,format='MP3',subtype='MPEG_LAYER_III',bitrate_mode='CONSTANT',compression_level=.55)
    data,sr=sf.read(path,dtype='float32')
    peak=float(np.max(np.abs(data)))
    if peak>.90:
        wave*=.84/peak
        sf.write(path,wave.astype(np.float32),RATE,format='MP3',subtype='MPEG_LAYER_III',bitrate_mode='CONSTANT',compression_level=.55)
        data,sr=sf.read(path,dtype='float32')
    assert sr==RATE and data.shape[1]==2 and np.isfinite(data).all() and np.max(np.abs(data))<=.91
    return dict(file=name,duration_seconds=round(len(data)/sr,3),rate=sr,channels=2,peak_dbfs=round(float(20*np.log10(np.max(np.abs(data)))),2),rms_dbfs=round(float(20*np.log10(np.sqrt(np.mean(data**2)))),2),bytes=path.stat().st_size,sha256=hashlib.sha256(path.read_bytes()).hexdigest())

if __name__=="__main__":
    print(json.dumps([write("civilianLaunch.mp3",cue()),write("civilianLanding.mp3",cue(True))],indent=2))
