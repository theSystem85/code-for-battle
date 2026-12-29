"""Generate original non-musical UI effects, PCM for sample-accurate looping."""
import math
import struct
import wave
from pathlib import Path
import random

RATE = 24000
OUT = Path(__file__).resolve().parents[1] / "public/sound"
tau = 2 * math.pi

def write(name, samples):
    with wave.open(str(OUT / name), "wb") as file:
        file.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        file.writeframes(b"".join(struct.pack("<h", round(max(-1, min(1, x)) * 32767)) for x in samples))

# Phase-coherent 2-second cycle: steady electronic scan with flutter and soft clicks.
rng = random.Random(1903)
phases = [(f, rng.uniform(0, tau), 0.003 + rng.random()*0.004) for f in range(600, 2401, 53)]
loop = []
for i in range(2 * RATE):
    t = i / RATE
    pulse = (0.5 - 0.5 * math.cos(tau * 4 * t)) ** 4
    flutter = 0.6 + 0.4 * math.cos(tau * 12 * t)
    noise = sum(a * math.sin(tau*f*t + p) for f,p,a in phases)
    voltage = 0.060 * math.sin(tau*164*t + .15*math.sin(tau*3*t))
    scan = 0.035 * math.sin(tau*488*t + 1.8*math.sin(tau*4*t))
    loop.append(voltage + pulse*(scan+noise)*flutter)
write("perkResearchLoop.wav", loop)

# One short non-melodic confirmation: ascending spectral sweep, tactile tick, tail.
rng = random.Random(601)
last = 0
complete = []
for i in range(int(.85 * RATE)):
    t = i / RATE
    raw = rng.uniform(-1, 1)
    last = .8 * last + .2 * raw
    attack = min(1, t / .009)
    tail = min(1, (.85-t)/.035)
    sweep = math.sin(tau*(310*t + 1180*t*t)) * math.exp(-7*t)
    glass = math.sin(tau*(880*t + 105*t*t) + .4*math.sin(tau*47*t)) * math.exp(-5*t)
    click = last * math.exp(-32*t)
    complete.append(attack*tail*(.22*sweep + .13*glass + .16*click))
write("perkResearchComplete.wav", complete)
