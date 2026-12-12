"""片尾（8 秒）的声音：从哀歌素材 l1（tools/clips/l1.wav，MusicGen 生成，正片没用过这一段）里取开头 8 秒，
加一点大厅混响、摊成立体声、头尾淡入淡出，写到 assets/end.wav（48 kHz 立体声）。
在视频目录下运行： python tools/end_sound.py
响度对着正片最后几秒（约 −23 到 −25 dBFS）。没有随机数以外的不确定性：混响的噪声用固定种子。"""
import numpy as np, soundfile as sf
from scipy.signal import resample_poly, fftconvolve, butter, sosfilt
SR, DUR = 48000, 8.0
x, sr = sf.read("tools/clips/l1.wav")
x = resample_poly(x[: int(sr * (DUR + 0.5))], SR, sr)[: int(SR * DUR)]
x = sosfilt(butter(2, 40, "hp", fs=SR, output="sos"), x)
rng = np.random.default_rng(805)
n = int(SR * 2.2); env = np.exp(-np.arange(n) / (SR * 0.55))
out = np.zeros((len(x), 2))
for ch in range(2):
    ir = rng.standard_normal(n) * env; ir /= np.sqrt((ir ** 2).sum())
    wet = fftconvolve(x, ir)[: len(x)]
    out[:, ch] = x + 0.45 * wet
t = np.arange(len(x)) / SR
fade = np.clip(t / 0.9, 0, 1) ** 2 * np.clip((DUR - 0.05 - t) / 2.6, 0, 1) ** 1.5
out *= fade[:, None]
out *= 10 ** (-24.5 / 20) / np.sqrt((out ** 2).mean())
peak = np.abs(out).max()
if peak > 0.5: out *= 0.5 / peak
sf.write("assets/end.wav", out.astype(np.float32), SR, subtype="PCM_16")
print("end.wav %.3f s  rms %.1f dBFS  peak %.1f dBFS" % (len(out) / SR, 20 * np.log10(np.sqrt((out ** 2).mean())), 20 * np.log10(np.abs(out).max())))
