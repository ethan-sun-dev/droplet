"""片尾的八秒尾奏，接正片结束时的 D 和弦，输出 48 kHz 立体声。"""
import numpy as np
import soundfile as sf
from scipy.signal import fftconvolve
from score import SR, coda

DUR = 8.0
x = coda().T
rng = np.random.default_rng(805)
n = int(SR * 2.2); env = np.exp(-np.arange(n) / (SR * 0.55))
out = np.zeros_like(x)
for ch in range(2):
    ir = rng.standard_normal(n) * env; ir /= np.sqrt((ir ** 2).sum())
    wet = fftconvolve(x[:, ch], ir)[: len(x)]
    out[:, ch] = x[:, ch] + 0.45 * wet
t = np.arange(len(x)) / SR
fade = np.clip(t / 0.9, 0, 1) ** 2 * np.clip((DUR - 0.05 - t) / 2.6, 0, 1) ** 1.5
out *= fade[:, None]
out *= 10 ** (-24.5 / 20) / np.sqrt((out ** 2).mean())
peak = np.abs(out).max()
if peak > 0.5: out *= 0.5 / peak
sf.write("assets/end.wav", out.astype(np.float32), SR, subtype="PCM_16")
print("end.wav %.3f s  rms %.1f dBFS  peak %.1f dBFS" % (len(out) / SR, 20 * np.log10(np.sqrt((out ** 2).mean())), 20 * np.log10(np.abs(out).max())))
