"""《水滴：末日战役》V2 的声音。

在视频目录下运行：
    python tools/sound.py                  → assets/sound.wav
    python tools/sound.py 路径.wav           → 写到别处，核对用
    python tools/sound.py 路径.wav 43 58.5   → 只导出这一段（小样）
    TRACE=66.5,70.6 <同上>                                              → 另外打印这一段每 0.05 秒各路的音量（核对某一下响没响出来）

配乐：score.py 里的原创管弦乐，按镜头和实际爆炸时刻编排。设置 DROPLET_SCORE=musicgen 可使用旧版配乐片段。
音效：舰体共振、撕裂、发动机与爆炸按时刻和距离合成，近景叠加运动声像与金属摩擦录音。
时间对着 film.js 的 T 和镜头表；击穿和爆炸的时间用的是和 film.js 同一套公式，改了那边这里要跟着改。
"""

import os
import sys
import wave
from fractions import Fraction

import numpy as np
import soundfile as sf
from scipy.ndimage import median_filter
from scipy.signal import resample_poly

import score

SR = 48000
DUR = 100.0
N = int(SR * DUR)
HERE = os.path.dirname(os.path.abspath(__file__))

T_DROP, T_AIM, T_IGNITE, T_GO, T_SLOW, T_STRIKE, T_ROW1, T_ALARM, T_LASER = 12.0, 38.0, 40.0, 42.0, 44.2, 46.0, 58.0, 60.0, 63.6
T_SURV, T_AFTER, T_FACE, T_LEAVE, T_CARD = 76.4, 81.0, 86.0, 89.6, 91.0

# 第 k 艘什么时候被击穿、什么时候爆炸：和 film.js 里一样的算法
NH = 2013
TURNS = {99: 0.42, 199: 0.36, 299: 0.32}


def gap(k):
    if k < 7:
        return 0.75
    if k < 99:
        return 6.75 * (((k - 6) / 93) ** 0.625 - ((k - 7) / 93) ** 0.625)
    return 18 * (((k - 98) / (NH - 99)) ** 0.8 - ((k - 99) / (NH - 99)) ** 0.8)


HITS, BOOMS, RATE = np.zeros(NH), np.zeros(NH), np.zeros(NH)
clock = T_STRIKE
for k in range(NH):
    HITS[k] = clock
    BOOMS[k] = clock + (1.4 if k < 8 else max(0.45, 1.4 - (k - 8) * 0.02))
    RATE[k] = 1 / gap(k)          # 每秒几艘
    clock += gap(k) + TURNS.get(k, 0.0)
LAST = float(HITS[-1])


def fleet():
    """每一艘在哪、往哪逃、什么时候开始逃：film.js 开头那段的算法原样搬过来（同一个随机数发生器、同样的调用次序），
    按被击穿的先后排好。只有两个骑在战舰上的镜头（66.5–70.5、76.4–81 秒）用：那里谁近谁远要照实算，声音才对得上画面里的火光。"""
    cols, rows, extra, esc_n, m = 100, 20, 15, 2, 0xFFFFFFFF
    seed = [5231]

    def rnd():
        seed[0] = (seed[0] + 0x6D2B79F5) & m
        x = ((seed[0] ^ (seed[0] >> 15)) * (1 | seed[0])) & m
        x = ((x + (((x ^ (x >> 7)) * (61 | x)) & m)) & m) ^ x
        return (x ^ (x >> 14)) / 4294967296

    base = [((49.5 - c) * 46.0, (r - 9.5) * 46.0, 0.0) for r in range(rows) for c in range(cols)]
    row = [r for r in range(rows) for c in range(cols)]
    esc = [r == rows - 1 and c >= cols - esc_n for r in range(rows) for c in range(cols)]
    for i in range(extra):
        a, b = rnd(), rnd()
        d = -120 - 380 * rnd()
        e = rnd()
        base.append((3218.4, -58.9, -1516.6) if i == 0 else ((a - 0.5) * 4200, 640 + 240 * b, d) if i % 3 == 0
                    else ((a - 0.5) * 4200, -640 - 240 * b, d) if i % 3 == 1 else ((-1 if a < 0.5 else 1) * (2500 + 300 * b), (e - 0.5) * 700, d))
        row.append(-1)
        esc.append(False)
    base = np.array(base)
    order = [s for s in (r * cols + (cols - 1 - i if r % 2 else i) for r in range(rows) for i in range(cols)) if not esc[s]]
    order += sorted(range(rows * cols, rows * cols + extra), key=lambda s: -base[s, 0])
    alarm, drift = np.zeros(len(base)), np.zeros((len(base), 3))
    for s in range(len(base)):
        alarm[s] = 61.5 if esc[s] else 1e6 if row[s] in (0, 1) else T_ALARM + 4 * rnd()
        v = np.array([-0.35, 0.7, -0.6]) if esc[s] else np.array([(rnd() - 0.5) * 1.6, 0.25 + 0.9 * rnd(), (rnd() - 0.5) * 2.2])
        drift[s] = v / np.linalg.norm(v) * 0.5 * (11 if esc[s] else 1.5 + 3.5 * rnd())
        rnd()
    last = rows * cols - 1                                     # "青铜时代"号：最后一个队列的最后一艘，76.4 秒起镜头骑着它
    return base[order], drift[order], alarm[order], (base[last], drift[last], alarm[last])


F_BASE, F_DRIFT, F_ALARM, BRONZE = fleet()
assert len(F_BASE) == NH
KA = 1140                                                      # 66.5–70.5 秒镜头骑着的那一艘（film.js 镜头表里的 order[1140]）
SHOT_A, SHOT_B = (66.5, 70.5), (76.4, 81.0)


def pos(k, t):
    """第 k 艘在 t 这一刻的位置（被击穿后就停在原地）。"""
    return F_BASE[k] + F_DRIFT[k] * max(0.0, min(t, HITS[k]) - F_ALARM[k]) ** 2


def away(k, t):
    """t 这一刻，第 k 艘离镜头骑着的那一艘多远（照实算，单位百米）。"""
    if t < SHOT_B[0]:
        return float(np.linalg.norm(pos(k, t) - pos(KA, t)))
    tc = min(t, SHOT_B[1])
    return float(np.linalg.norm(pos(k, t) - (BRONZE[0] + BRONZE[1] * (tc - BRONZE[2]) ** 2)))


def turned(v, k):
    """第 k 艘舰体坐标里的一个方向，转向之后在世界坐标里朝哪（和 film.js 的 turnAt 一样，转完了的）。"""
    d = F_DRIFT[k] / np.linalg.norm(F_DRIFT[k])
    sn = float(np.hypot(d[0], d[2]))
    if sn < 1e-4:
        return np.array(v, float)
    ax, a = np.array([d[2] / sn, 0.0, -d[0] / sn]), float(np.arctan2(sn, d[1]))
    v = np.array(v, float)
    return v * np.cos(a) + np.cross(ax, v) * np.sin(a) + ax * np.dot(ax, v) * (1 - np.cos(a))


# 66.5–70.5 秒的镜头在舰首往后看（舰体坐标里：镜头 (2.75, 5.7, -1.05)，看向 (0.55, -3.25, -0.1)，背朝上的那面是 -z）。画面的右边在世界坐标里朝哪：
RIGHT_A = turned(np.cross([0.0, 0.0, -1.0], [2.2, 8.95, -0.95]) / np.linalg.norm(np.cross([0.0, 0.0, -1.0], [2.2, 8.95, -0.95])), KA)


def side(k, t):
    """66.5–70.5 秒的镜头里，第 k 艘在画面的左边还是右边（-0.8 … 0.8）。"""
    v = pos(k, t) - pos(KA, t)
    return float(np.clip(1.3 * np.dot(v, RIGHT_A) / (np.linalg.norm(v) + 1e-9), -0.8, 0.8))


# 66.5–70.5 秒里从这艘船旁边经过的击穿 / 爆炸：离它不到这么远的算"近处"，另有一套算法（见"音效"里的 near）
NEAR_H, NEAR_B, G_NEAR_H, G_NEAR_B = 160.0, 300.0, 0.5, 1.75


def is_near(k, t, lim, margin=0.0):
    return k != KA and SHOT_A[0] <= t < SHOT_A[1] - margin and away(k, t) < lim


PASSES = []                                                    # 近处的爆炸一轮一轮来：每一轮 [(时刻, 距离, 左右), …]
for k in range(NH):
    if is_near(k, float(BOOMS[k]), NEAR_B, 0.1):               # 切走前 0.1 秒以内才炸的不算：刚冒头就被切掉，只会在剪辑点上多出一声闷响
        e = (float(BOOMS[k]), away(k, float(BOOMS[k])), side(k, float(BOOMS[k])))
        if PASSES and e[0] - PASSES[-1][-1][0] < 0.3:
            PASSES[-1].append(e)
        else:
            PASSES.append([e])


# ---------- 工具 ----------

def tt(dur):
    return np.arange(int(round(dur * SR))) / SR


def smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def swell(t, a0, a1, b0, b1):
    """a0→a1 渐入，b0→b1 渐出。"""
    return smooth((t - a0) / (a1 - a0)) * (1 - smooth((t - b0) / (b1 - b0)))


def dip(t0, depth, pre, hold, rel):
    """t0 之前 pre 秒起往下让，到 t0 让到 depth 倍，保持 hold 秒，再用 rel 秒回来。"""
    return 1 - (1 - depth) * smooth((tk - (t0 - pre)) / pre) * (1 - smooth((tk - (t0 + hold)) / rel))


def filt(x, lo=0.0, hi=0.0, order=2):
    """频域里的零相位滤波（Butterworth 幅度）：lo 是高通点，hi 是低通点，0 表示不用。"""
    n = x.shape[-1]
    f = np.fft.rfftfreq(n, 1 / SR)
    h = np.ones_like(f)
    if hi > 0:
        h /= np.sqrt(1 + (f / hi) ** (2 * order))
    if lo > 0:
        h /= np.sqrt(1 + (lo / np.maximum(f, 1e-9)) ** (2 * order))
    return np.fft.irfft(np.fft.rfft(x, axis=-1) * h, n, axis=-1)


def put(bus, sig, t, gain=1.0, pan=0.0):
    """sig 是单声道 (n,) 或立体声 (2, n)，从 t 秒起加进总线；pan：-1 左，1 右（立体声素材是把另一边压小）。"""
    i = int(round(t * SR))
    sig = np.atleast_2d(sig)
    if i < 0:
        sig, i = sig[:, -i:], 0
    sig = sig[:, : max(0, N - i)]
    n = sig.shape[1]
    if sig.shape[0] == 1:
        a = (pan + 1) * np.pi / 4
        bus[0, i:i + n] += sig[0] * (gain * np.cos(a) * np.sqrt(2))
        bus[1, i:i + n] += sig[0] * (gain * np.sin(a) * np.sqrt(2))
    else:
        bus[0, i:i + n] += sig[0] * gain * min(1.0, 1.0 - pan)
        bus[1, i:i + n] += sig[1] * gain * min(1.0, 1.0 + pan)


def band(r, n, lo, hi, wide=True, order=3):
    """一段只留 lo–hi 赫兹的噪声，均方根为 1。wide：左右两路各用各的噪声（听起来宽）；否则两路一样（在正中）。"""
    x = r.standard_normal((2, n)) if wide else np.tile(r.standard_normal(n), (2, 1))
    x = filt(x, lo, hi, order)
    return x / np.sqrt(np.mean(x ** 2) + 1e-20)


def unit(x):
    return x / (np.abs(x).max() + 1e-12)


def make_ir(rt_lo, rt_hi, dur, seed, pre=0.025):
    """大厅的脉冲响应：分三段的噪声，各自按自己的混响时间衰减（高频死得快）。"""
    n = int(dur * SR)
    t = np.arange(n) / SR
    r = np.random.default_rng(seed)
    ir = np.zeros((2, n))
    for lo, hi, rt in ((0, 350, rt_lo), (350, 2200, 0.5 * (rt_lo + rt_hi)), (2200, 0, rt_hi)):
        ir += filt(r.standard_normal((2, n)), lo, hi, 2) * np.exp(-6.91 * t / rt)
    ir *= 1 - np.exp(-t / 0.012)
    k = int(pre * SR)
    ir = np.concatenate([np.zeros((2, k)), ir[:, : n - k]], axis=1)
    return ir / np.sqrt((ir ** 2).sum(axis=1, keepdims=True))


def reverb(x, ir):
    m = 1 << (x.shape[1] + ir.shape[1] - 2).bit_length()
    return np.fft.irfft(np.fft.rfft(x, m, axis=1) * np.fft.rfft(ir, m, axis=1), m, axis=1)[:, : x.shape[1]]


def rms(x, a, b):
    return float(np.sqrt(np.mean(x[:, int(a * SR):int(b * SR)] ** 2)))


def peak(x, a, b):
    return float(np.abs(x[:, int(a * SR):int(b * SR)]).max())


def db(v):
    return 20 * np.log10(max(v, 1e-9))


tk = np.arange(N) / SR

# =====================================================================================
# 音效：按物理过程合成
# =====================================================================================

def explosion(seed, size=1.0):
    """一次聚变爆炸。六个频段的噪声各按各的速度衰减：最高的十分之一秒就没了，最低的滚上两三秒。
    起头是三毫秒的全频爆裂和一个冲击波的压力脉冲（陡然升起、几十毫秒落回去再略微变负——真实爆炸的波形）；
    后面跟着两到四次小一号的二次爆炸；碎片是一阵越来越稀的噼啪。
    "轰"的那一下不用往下滑的正弦做——那是电子鼓的做法，一听就是合成器。"""
    r = np.random.default_rng(seed)
    t = tt(4.6 + 1.6 * size)
    n = len(t)
    out = np.zeros((2, n))

    def wobble(lo, hi, depth):                                                       # lo–hi 赫兹的随机起伏
        m = filt(r.standard_normal(n), lo, hi, 2)
        return np.clip(1 + depth * m / np.sqrt(np.mean(m ** 2)), 0.2, 2.4)

    roll = 1 + (wobble(0, 7, 0.45) - 1) * (1 - np.exp(-t / 0.5))                     # 低频的滚动：忽大忽小，像闷雷（起爆的那半秒不滚）
    subs = [(0.0, 1.0)] + [(float(r.uniform(0.07, 0.95)), float(r.uniform(0.2, 0.55))) for _ in range(int(r.integers(2, 5)))]
    for lo, hi, dec, g, att, wide in ((22, 55, 2.4, 0.8, 0.012, False), (55, 130, 1.6, 0.9, 0.007, False), (130, 330, 1.0, 0.76, 0.004, True),
                                      (330, 900, 0.55, 0.52, 0.002, True), (900, 2800, 0.28, 0.42, 0.001, True), (2800, 10000, 0.12, 0.3, 0.0006, True)):
        env = np.zeros(n)
        for d, a in subs:
            tp = np.clip(t - d, 0, None)
            env += a * (t >= d) * (1 - np.exp(-tp / att)) * np.exp(-tp / (dec * size * (1.0 if d == 0 else 0.7))) * (1 + 1.6 * np.exp(-tp / 0.14))   # 头十分之一秒格外响
        out += g * band(r, n, lo, hi, wide) * env * (roll if hi <= 330 else wobble(6, 40, 0.3))      # 中高频：火球翻滚时的抖动
    out += 1.8 * r.standard_normal((2, n)) * np.exp(-t / 0.003)                      # 起爆：三毫秒，什么频率都有
    for d, a in subs:                                                                # 冲击波：胸口挨的那一下
        td = 0.03 * size * (1.0 if d == 0 else 0.6)
        tp = np.clip(t - d, 0, None)
        out += 5.0 * a * (t >= d) * (1 - tp / td) * np.exp(-tp / td)
    rate = 520 * np.exp(-t / 0.45) + 70 * np.exp(-t / 1.6)                           # 碎片：每秒几百下，很快稀下去
    imp = (r.random((2, n)) < rate / SR) * r.exponential(1.0, (2, n))
    out += 0.4 * unit(filt(imp, 1200, 9000, 2)) * (1 - np.exp(-t / 0.03))
    out *= np.clip((t[-1] - t) / 0.4, 0, 1)
    return unit(np.tanh(out / (2.6 * np.sqrt(np.mean(out[:, : int(0.6 * SR)] ** 2)))))   # 压到顶：真的爆炸录下来，头上都是削平的


def pierce(seed, size=1.0, parts=False):
    """水滴穿过舰体的那一下：第 0.06 秒从这一侧进，九毫秒后从那一侧出。
    金属的声音是一组共振：四十多个频率互不成倍数的模态，高的几十毫秒就停，低的拖半秒。
    激起它们的先是那两下撞击，然后是一秒多"咯吱咯吱"的受力声——一串越来越慢、间隔不齐的小冲击。"""
    r = np.random.default_rng(seed)
    t = tt(2.2)
    n = len(t)
    t0, t1 = 0.06, 0.069
    hit = lambda d: (t >= t0) * np.exp(-np.clip(t - t0, 0, None) / d) + 0.7 * (t >= t1) * np.exp(-np.clip(t - t1, 0, None) / d)
    w0, w1 = int((t0 + 0.02) * SR), int((t0 + 0.3) * SR)
    body = lambda x: x / np.sqrt(np.mean(x[..., w0:w1] ** 2))                                    # 按撞击后 0.02–0.3 秒的均方根对齐：各成分的分量好比较
    on = (t >= t0).astype(float)
    tp = np.clip(t - t0, 0, None)
    P = {}
    P["掠过"] = 0.5 * band(r, n, 700, 6000) * np.exp(-0.5 * ((t - t0 + 0.008) / 0.02) ** 2)     # 撞上之前几十毫秒的一阵风
    P["撞击"] = 1.6 * r.standard_normal((2, n)) * hit(0.004)
    # 舰体的共振
    exc = r.standard_normal((2, n)) * hit(0.012)
    exc[:, int(t0 * SR)] += 40.0
    exc[:, int(t1 * SR)] += 28.0
    tc, ticks = t0 + 0.14, []
    while tc < t[-1] - 0.45:
        ticks.append(tc)
        tc += r.uniform(0.6, 1.5) / (22 + 48 * np.exp(-(tc - t0) / 0.5))                       # 每秒七十下慢到二十几下
    ticks = np.array(ticks)
    exc[:, (ticks * SR).astype(int)] += 22.0 * r.uniform(0.2, 1.0, len(ticks)) * np.exp(-(ticks - t0) / 0.6) * (1 - np.exp(-(ticks - t0 - 0.12) / 0.08))
    F = np.fft.rfftfreq(n, 1 / SR)[1:]
    K = 46
    fk = np.exp(r.uniform(np.log(110), np.log(7200), K))
    tau = (0.03 + 0.4 * (130 / fk) ** 0.85) * r.uniform(0.5, 1.5, K) * size
    amp = r.uniform(0.25, 1.0, K) * (fk / 400) ** -0.25
    H = np.zeros((2, len(F)), complex)
    for k in range(K):
        h = amp[k] / (1 + 1j * np.pi * fk[k] * tau[k] * (F / fk[k] - fk[k] / F))
        a = r.uniform(0.15, 0.85) * np.pi / 2
        H[0] += h * np.cos(a)
        H[1] += h * np.sin(a)
    E = np.fft.rfft(exc, axis=1)
    E[:, 1:] *= H
    E[:, 0] = 0
    P["共振"] = RING * body(np.fft.irfft(E, n, axis=1))
    # 撕裂：1.5–7.5 kHz 的噪声，被一串间隔不齐的短脉冲切碎（金属一段一段地裂开）
    times = t0 + 0.004 + np.cumsum(r.uniform(0.004, 0.011, 400))
    idx = (times * SR).astype(int)
    idx = idx[idx < n]
    am = np.zeros(n)
    am[idx] = r.uniform(0.3, 1.0, len(idx))
    am = np.convolve(am, np.exp(-np.arange(int(0.003 * SR)) / (0.0009 * SR)))[:n]
    P["撕裂"] = 0.55 * body(band(r, n, 1500, 7500) * am * np.exp(-tp / 0.2))
    # 闷响：整艘船被撞得一震（低频噪声，不是正弦）
    P["闷响"] = 0.6 * body(band(r, n, 32, 115, wide=False) * on * (1 - np.exp(-tp / 0.003)) * np.exp(-tp / 0.2))
    if parts:
        return P
    out = sum(P.values()) * np.clip((t[-1] - t) / 0.3, 0, 1)
    return unit(np.tanh(out / (3.2 * np.sqrt(np.mean(out[:, w0:w1] ** 2)))))                     # 撞击的尖峰压平（录音里也是顶到头的），后面的金属声才出得来


RING = 1.0          # 共振相对其他成分（撕裂 0.55、闷响 0.6）的分量：小了只剩"啪"的一声，大了像敲钟


def vent(dur, seed):
    """被击穿之后、爆炸之前：伤口往外喷，里面越烧越响。到爆炸的那一刻戛然而止（被爆炸盖住）。"""
    r = np.random.default_rng(seed)
    t = tt(dur)
    n = len(t)
    h = np.clip(t / dur, 0, 1)
    flut = filt(r.standard_normal(n), 0, 30, 2)
    flut = np.clip(1 + 0.35 * flut / np.sqrt(np.mean(flut ** 2)), 0.3, 1.8)
    x = 0.9 * band(r, n, 120, 1500) * (0.06 + h ** 2.2) + 0.5 * band(r, n, 2500, 10000) * h ** 1.5 * flut + 0.8 * band(r, n, 30, 120, wide=False) * h ** 3
    return unit(x * np.clip(t / 0.05, 0, 1) * np.clip((t[-1] - t) / 0.02, 0, 1))


def engine(seed, dur):
    """贴着镜头的聚变发动机，均方根为 1。光是一段滤过的噪声听起来像瀑布、像空调；真的火箭发动机是"活"的：
    低频在滚（忽大忽小），喷流不稳（每秒十几二十下的抖动），喷口一阵一阵地噼啪（中高频被切成碎块）。没有音高。"""
    r = np.random.default_rng(seed)
    n = int(round(dur * SR))

    def wobble(lo, hi, depth):
        m = filt(r.standard_normal(n), lo, hi, 2)
        return np.clip(1 + depth * m / np.sqrt(np.mean(m ** 2)), 0.0, 3.0)

    x = 1.0 * band(r, n, 22, 80, wide=False) * wobble(0, 2.5, 0.35)            # 滚动
    x += 0.85 * band(r, n, 80, 350) * wobble(5, 30, 0.45)                      # 抖动
    x += 0.5 * band(r, n, 350, 3000) * wobble(15, 120, 0.9) ** 2               # 噼啪：平方之后大半时间很小，一阵一阵地冒出来
    x += 0.1 * band(r, n, 3000, 9000) * wobble(0, 6, 0.3)                      # 喷流的嘶嘶声
    return x / np.sqrt(np.mean(x ** 2))


def whoosh(seed, dur=2.4):
    """水滴出发：一声脆响，接一阵越来越低的风。"""
    t = tt(dur)
    r = np.random.default_rng(seed)
    x = np.zeros((2, len(t)))
    for lo, hi, t0, w, g in ((2200, 7000, 0.02, 0.07, 1.0), (900, 2600, 0.10, 0.14, 0.9), (350, 1100, 0.30, 0.26, 0.8), (120, 420, 0.65, 0.5, 0.7), (30, 120, 0.2, 0.5, 0.9)):
        x += g * band(r, len(t), lo, hi, wide=lo > 120) * np.exp(-0.5 * ((t - t0) / w) ** 2)
    return unit(x * np.minimum(1, t / 0.003) * np.clip((t[-1] - t) / 0.2, 0, 1))


def puff(seed):
    """光环每冒出一圈的那一下：一小团低频的气，没有音高。"""
    t = tt(0.5)
    r = np.random.default_rng(seed)
    x = band(r, len(t), 45, 210, wide=False) * (1 - np.exp(-t / 0.015)) * np.exp(-t / 0.11) + 0.3 * band(r, len(t), 900, 4200) * np.exp(-t / 0.035)
    return unit(x * np.clip((t[-1] - t) / 0.05, 0, 1))


# 镜头的远近。d 的单位是百米（和 film.js 一样）；电影里的远近是压缩过的，不照实算
def gain_at(d):
    return (1 + d / 300) ** -0.9


CUTS = (14000, 7000, 3500, 1800, 900, 450)          # 离得越远，高频滤得越多：六档


def cls(d):
    fc = 14000 / (1 + d / 180)
    return int(np.clip(round(np.log2(14000 / fc)), 0, len(CUTS) - 1))


SHOTS_T = (46.5, 48.8, 51.0, 54.9, 57.1, 60.5, 62.4, 66.5, 70.5, 76.4, 81.0)     # 击穿开始之后，镜头在这些时刻切


def listen(t, k, u):
    """t 这一刻，镜头离第 k 艘多远（按 film.js 的镜头表粗略算）。
    u 是这一艘自己的 0–1 随机数：在分不清谁是谁的远景里，它决定这一艘算远还是算近。"""
    row, i = divmod(k, 100)
    x = (49.5 - (i if row % 2 == 0 else 99 - i)) * 46 if k < 2000 else 0.0
    if t < 46.5:                                    # 第一艘的甲板上
        return abs(x - 2277) + 3 if row == 0 else 900
    if t < 48.8:
        return float(np.hypot(x - 2305, 30)) if row == 0 else 900
    if t < 51:
        return float(np.hypot(x - 1905, 19)) if row == 0 else 900
    if t < 54.9:                                    # 贴着第 22 艘：别的战舰在几千米外，又远又闷，一艘比一艘近；只有这一艘在耳边
        d = float(np.hypot(x - 1265, 6))
        return (d if k == 22 else 4 * d + 300) if row == 0 else 900
    if t < 57.1:
        u = (t - 54.9) / 2.2
        cam_x = -764 - 628 * u + 220 * u * (1 - u)
        return float(np.hypot(x - cam_x, 108 + 34 * u))
    if t < 60.5:                                    # 队列尽头，火一路烧过来
        return float(np.hypot(x + 2760, 500)) if row < 2 else 1500 * (0.7 + 0.7 * u)
    if t < 62.4:
        return float(np.linalg.norm(pos(k, t) - [20, -280, -7]))
    if t < 66.5:                                    # 从上面往下看
        return 700 * (0.5 + u)
    if t < 70.5:                                    # 骑在一艘逃跑的战舰上：除了从旁边经过的那几轮（另算，见 NEAR），其余的都在远处，和远景里差不多
        return 1400 + 0.6 * away(k, t)
    if t < 76.4:                                    # 远看整面墙
        return 2600 * (0.7 + 0.6 * u)
    return away(k, t)                               # 骑在逃出去的"青铜时代"号上：爆炸都在十几万米开外，越来越远


def cuts(sig, t, k, u):
    """声音还没完镜头就切了：从切的那一帧起，音量跟着新镜头的远近走（0.12 秒过渡；一次最多变 12 dB，不然刚炸的那一下像被掐掉）。"""
    n = sig.shape[-1]
    env = None
    for c in SHOTS_T:
        if t < c < t + n / SR:
            if env is None:
                env, ts = np.ones(n), t + np.arange(n) / SR
            env *= 1 + (np.clip(gain_at(listen(c + 1e-3, k, u)) / gain_at(listen(c - 1e-3, k, u)), 0.25, 2.5) - 1) * smooth((ts - c) / 0.12)
    return sig if env is None else sig * env


rng = np.random.default_rng(5)
SFX, AIR, HERO = (np.zeros((2, N)) for _ in range(3))     # SFX 进混响；AIR 是环境（发动机、余烬），不进；HERO 是特写的那一艘，它响的时候别的要让一让（见"混响、总线、限幅"）

print("合成音效……", flush=True)
EXPLO = [explosion(100 + i, 0.8 + 0.5 * (i % 4) / 3) for i in range(12)]
PIERCE = [pierce(300 + i) for i in range(10)]
EXPLO_D = [[x if c == 0 else unit(filt(x, 0, CUTS[c], 2)) * (0.9 ** c) for c in range(len(CUTS))] for x in EXPLO]
PIERCE_D = [[x if c == 0 else unit(filt(x, 0, CUTS[c], 2)) * (0.85 ** c) for c in range(len(CUTS))] for x in PIERCE]
HERO_BOOM = explosion(900, 1.6)
HERO_PIERCE = pierce(901, 1.3)
HERO_PIERCE_A = pierce(903, 1.3)                    # 66.5–70.5 秒骑着的那一艘
TH_A, TB_A = float(HITS[KA]), float(BOOMS[KA])
# 66.5–70.5 秒：水滴一个队列一个队列扫上来，每一轮都从这艘船旁边经过一次（舰体被火光照亮的那四下），一轮比一轮近。
# 离得这么近的爆炸一艘不落都单独放（别处每秒只挑 4 艘），照实际的距离和左右：
#   音量按 (1 + d/100)^-1.5 —— 隔 100 是 0.35，隔 300 是 0.125；高频只按实际距离滤（都还亮），尾巴收短到半秒：
#   这四下要一下一下分得开、对得上火光，拖着两三秒的低频滚在一起就成了一片；
#   照实际距离四轮只差三四 dB，再推一把（0.9 → 1.1 倍）；
#   每一轮炸开的那零点几秒，配乐、发动机、远处连成一片的那层都让一下（PASS_DIP）——这一段本来就顶着限幅器，
#   不让的话爆炸再大也只是连它自己一起被限幅器压下去，总音量纹丝不动。
# 每一轮爆炸前 0.45 秒是这几艘被击穿的那一下：也放，但小得多（爆炸才是画面里亮的那一下）
push = lambda t: float(np.interp(t, [SHOT_A[0], TH_A], [0.9, 1.1]))


PASS_DIP = np.ones(N)
for g in PASSES:
    PASS_DIP *= dip(g[0][0], 0.62, 0.06, 0.16, 0.3)


def near(sig, t, d, tail):
    """骑着战舰的镜头里，从旁边经过的一艘：按距离定音量，尾巴收短，切走的那一帧压到四分之一。"""
    n = min(sig.shape[1], int((4 * tail + 0.3) * SR))
    ts = np.arange(n) / SR
    return sig[:, :n] * (np.exp(-ts / tail) * (1 - 0.75 * smooth((t + ts - SHOT_A[1]) / 0.12)) * np.clip((ts[-1] - ts) / 0.3, 0, 1) * (1 + d / 100) ** -1.5 * push(t))

FG = 4.0            # 后面每秒上百艘：每秒只单独放这么多次击穿、这么多次爆炸，其余的并进"连成一片"的那一层
r = np.random.default_rng(77)
played = [0, 0]
for k in range(NH):
    th, tb, u = float(HITS[k]), float(BOOMS[k]), float(r.random())
    dh, dbm = listen(th, k, u), listen(tb, k, u)
    pan_h, pan_b, pick_h, pick_b = float(r.uniform(-0.55, 0.55)), float(r.uniform(-0.55, 0.55)), r.random(), r.random()
    if k < 8:
        # 反打切换左右关系，画面里的火球从中央走向左侧。
        pan_h = float(np.clip((k - 2) * 0.16, -0.6, 0.6))
        pan_b = 0.2 * k if tb < 48.8 else -0.46 + 0.12 * (k - 2)
    if k in (0, 22):                                # 镜头贴着的两艘：第一艘（甲板上）、第 22 艘（舷号特写）
        bus = HERO if k == 22 else SFX
        put(bus, cuts(HERO_PIERCE if k == 22 else PIERCE[3], th - 0.06, k, u), th - 0.06, 0.9, 0.0)
        put(bus, vent(tb - th, 40 + k), th, 0.42 if k == 22 else 0.25 * gain_at(dbm))
        if k == 22:                                 # 炸开前不到零点一秒，往外喷的声音戛然而止：留一口气的空当，后面那一下才显得大
            HERO *= 1 - smooth((tk - (tb - 0.11)) / 0.04)
        put(bus, cuts(HERO_BOOM if k == 22 else EXPLO_D[5][cls(dbm)], tb, k, u), tb, 1.05 if k == 22 else 0.9 * gain_at(dbm), 0.0)
        played[0] += 1
        played[1] += 1
        continue
    if k == KA:                                     # 镜头骑着的这一艘：击穿就在耳边，发动机同时熄火（见下面"自己的发动机"），伤口喷了不到 0.4 秒镜头就切走
        sig = HERO_PIERCE_A * (1 - smooth((th - 0.06 + np.arange(HERO_PIERCE_A.shape[1]) / SR - SHOT_A[1]) / 0.04))   # 切走的那一帧掐掉，只留混响
        put(HERO, sig, th - 0.06, 0.9, 0.0)
        put(HERO, vent(SHOT_A[1] - th, 40 + k), th, 0.6)
        # 它炸开是切走之后 0.06 秒，从远处听；放得比别的远处的爆炸近得多：观众刚从这艘船上下来，这一下要认得出来（乐队的大和弦也砸在这一帧）
        put(SFX, EXPLO_D[7][cls(300.0)], tb, 0.85 * gain_at(300.0), 0.0)
        played[0] += 1
        played[1] += 1
        continue
    near_h, near_b = is_near(k, th, NEAR_H), is_near(k, tb, NEAR_B, 0.1)
    if near_h:
        d = away(k, th)
        put(SFX, near(PIERCE_D[int(r.integers(len(PIERCE)))][cls(d)], th - 0.06, d, 0.35), th - 0.06, G_NEAR_H, side(k, th))
        played[0] += 1
    elif k < 100 or pick_h < FG / RATE[k]:
        put(SFX, cuts(PIERCE_D[int(r.integers(len(PIERCE)))][cls(dh)], th - 0.06, k, u), th - 0.06, 0.5 * gain_at(dh), pan_h)
        played[0] += 1
    if near_b:
        d = away(k, tb)
        put(SFX, near(EXPLO_D[int(r.integers(len(EXPLO)))][cls(d)], tb, d, 0.5), tb, G_NEAR_B, side(k, tb))
        played[1] += 1
    elif k < 100 or (60.5 <= tb < 62.4 and dbm < 160) or pick_b < FG / RATE[k]:
        if 60.5 <= tb < 62.4:
            pan_b = float(np.clip((pos(k, tb)[0] - 20) / 75, -0.85, 0.85))
        put(SFX, cuts(EXPLO_D[int(r.integers(len(EXPLO)))][cls(dbm)], tb, k, u), tb, (0.85 if k < 100 else 0.62) * gain_at(dbm), pan_b)
        played[1] += 1

# 后二十秒每秒炸几十上百艘：一层连成一片的轰鸣，大小跟着"此刻每秒炸几艘"走，远近跟着镜头走
edges = np.arange(0, DUR + 0.05, 0.05)
cnt = np.histogram(BOOMS[100:], edges)[0] / 0.05
lvl, cur = np.zeros(len(cnt)), 0.0
for i, c in enumerate(cnt):                         # 起得快，落得慢
    cur = max(c, cur * np.exp(-0.05 / 0.9))
    lvl[i] = cur
level = np.sqrt(np.interp(tk, edges[:-1] + 0.025, lvl) / 100.0)
mod = filt(rng.standard_normal(N), 0, 5, 2)
mod = np.clip(1 + 0.35 * mod / np.sqrt(np.mean(mod ** 2)), 0.3, 1.9)
bed = (0.85 * band(rng, N, 24, 90, wide=False) + 0.85 * band(rng, N, 90, 380) + 0.5 * band(rng, N, 380, 1600) + 0.2 * band(rng, N, 1600, 7000)) * level * mod
# 66.5–70.5 秒骑在一艘船上：这一层退到后面（0.5 → 0.7，火线越烧越近），让从旁边经过的那几轮冒得出来
bed *= np.interp(tk, [0, 54.9, 60.5, 60.51, 66.5, 66.51, 70.5, 70.51, T_SURV, T_SURV + 0.01, 81], [0.5, 0.5, 0.8, 0.75, 0.8, 0.5, 0.7, 0.6, 0.7, 0.35, 0.2])
put(SFX, bed * PASS_DIP, 0.0, 0.11)

# 舰队的发动机：平时只有一点低频的底噪；60 秒拉响警报，几千台聚变发动机全开，随着战舰一艘艘没了又弱下去
eng = band(rng, N, 26, 85, wide=False) * (0.75 + 0.25 * np.sin(2 * np.pi * 0.11 * tk + 1.0)) * swell(tk, 0, 3.0, T_DROP - 0.08, T_DROP)
put(AIR, eng, 0.0, 0.02)
flee = (band(rng, N, 28, 260, wide=False) + 0.5 * band(rng, N, 260, 1400)) * swell(tk, T_ALARM, 64.0, 66.0, 78.5) * np.interp(tk, [0, 66.5, 66.51, 70.5, 70.51, 100], [1, 1, 0.8, 0.8, 0.6, 0.6])
put(AIR, flee, 0.0, 0.035)
# 逃出去的两艘：镜头骑在"青铜时代"号上，它的发动机就在身后一千米，轰鸣一下子在耳边
esc = (band(rng, N, 30, 300, wide=False) + 0.6 * band(rng, N, 300, 2400)) * swell(tk, T_SURV, T_SURV + 0.25, T_AFTER - 0.5, T_AFTER)
put(AIR, esc, 0.0, 0.045)                           # 平稳的一层打底；活的那一层是 engine()
t = tt(T_AFTER - T_SURV + 0.2)
put(AIR, engine(1999, len(t) / SR) * swell(t + T_SURV - 0.1, T_SURV, T_SURV + 0.25, T_AFTER - 0.5, T_AFTER), T_SURV - 0.1, 0.095)
# 自己的发动机：66.5–70.5 秒骑着的那一艘，同样在耳边；被击穿的那一刻熄火（画面里尾焰也是那一帧灭的）
# （engine() 用自己的随机数发生器，不动上面那些层用的那一串：已确认的段落一个采样都不变）
t = tt(SHOT_A[1] - SHOT_A[0] + 0.2)
put(AIR, engine(1140, len(t) / SR) * swell(t + SHOT_A[0] - 0.1, SHOT_A[0] - 0.02, SHOT_A[0] + 0.02, TH_A, TH_A + 0.12), SHOT_A[0] - 0.1, 0.105)
# 水滴：光环一圈一圈冒出来（每 0.4 秒一圈），出发的一阵风；飞到阵列一角的那两秒，一阵越来越近的呼啸，在第一艘被击穿的那一帧掐断
for i in range(5):
    put(SFX, puff(40 + i), T_IGNITE + 0.4 * i, 0.1 + 0.035 * i, 0.1)
put(SFX, whoosh(1), T_GO, 0.42)
t = tt(T_STRIKE - T_SLOW)
put(SFX, band(rng, len(t), 300, 3200) * (t / t[-1]) ** 2.6 * np.clip((t[-1] - t) / 0.004, 0, 1), T_SLOW, 0.2)
for i in range(9):
    put(SFX, puff(60 + i), T_FACE + 0.4 * i, 0.07 + 0.016 * i, 0.1)
put(SFX, whoosh(2), T_LEAVE, 0.36)
# 激光打在镜面上：一声炸裂，接一阵嘶嘶的余响
t = tt(0.7)
zap = 2.0 * rng.standard_normal((2, len(t))) * np.exp(-t / 0.002) + band(rng, len(t), 3000, 11000) * np.exp(-t / 0.09) + 0.8 * band(rng, len(t), 40, 160, wide=False) * np.exp(-t / 0.12)
put(SFX, unit(zap), T_LASER, 0.3, 0.2)
# 余烬：很稀的噼啪声，慢慢没了
t = tt(98.0 - T_AFTER)
imp = (rng.random((2, len(t))) < 14.0 / SR) * rng.exponential(1.0, (2, len(t)))
put(AIR, unit(filt(imp, 900, 7000, 2)) * swell(t, 0, 2.0, len(t) / SR - 6.0, len(t) / SR), T_AFTER, 0.05)

# =====================================================================================
# 旧版配乐：MusicGen 的片段 → 48 kHz、摊开成立体声、按段落铺
# =====================================================================================

def load(name, semi=0.0, lo=28.0, air=0.0):
    """读一个片段：转成 48 kHz 单声道。semi：升几个半音（靠变速，升了就变快变短）；air：500 Hz 以上提亮多少（0.6 约 +4 dB）。"""
    p = os.path.join(HERE, "clips", name + ".wav")
    if not os.path.exists(p):
        print(f"  缺配乐片段 {name}.wav（先跑 tools/music.py），这一段空着", flush=True)
        return None
    x, sr = sf.read(p, dtype="float64")
    if x.ndim > 1:
        x = x.mean(axis=1)
    fr = Fraction(SR / sr / 2 ** (semi / 12)).limit_denominator(400)
    x = filt(resample_poly(x, fr.numerator, fr.denominator), lo, 0, 2)
    return x + air * filt(x, 500, 0, 1) if air else x


def widen(x):
    """单声道 → 立体声：中频延迟十几毫秒后一正一反加到左右两路。单声道回放时正好抵消，不变味。"""
    d = int(0.013 * SR)
    side = 0.33 * filt(np.concatenate([np.zeros(d), x[:-d]]), 250, 6000, 2)
    st = np.stack([x + side, x - side])
    # 这样摊开，一个持续的长音会偏到一边去（开场那个大和弦偏右近 2 dB）：按两秒的窗把左右的响度拉平
    blk, k = SR // 10, 20
    nb = st.shape[1] // blk
    if nb > 2 * k:
        e = np.mean(st[:, : nb * blk].reshape(2, nb, blk) ** 2, axis=2) + 1e-12
        e = np.stack([np.convolve(np.pad(c, k, mode="edge"), np.ones(k) / k, mode="same")[k:-k] for c in e])
        g = np.interp(np.arange(st.shape[1]), (np.arange(nb) + 0.5) * blk, np.clip((e[1] / e[0]) ** 0.25, 0.7, 1.43))
        st = st * np.stack([g, 1 / g])
    return st


def onset(x, a, b, hold=0.2):
    """片段的 a–b 秒里，响度"上了一个台阶"的那一下在第几秒：后 hold 秒比前 hold 秒响得最多的地方（精确到 10 毫秒）。
    用来把乐队进来的那一下对到画面的某一帧上。"""
    blk = SR // 100
    p = np.mean(x[: len(x) // blk * blk].reshape(-1, blk) ** 2, axis=1) + 1e-12
    k = int(hold * 100)
    c = np.concatenate([[0.0], np.cumsum(p)])
    i = np.arange(max(k, int(a * 100)), min(len(p) - k, int(b * 100)))
    j = int(i[np.argmax((c[i + k] - c[i]) / (c[i] - c[i - k]))])
    mid = np.sqrt((c[j + k] - c[j]) * (c[j] - c[j - k])) / k         # 前后两级的几何平均：第一个超过它的 10 毫秒就是起点
    return next((q for q in range(j - 6, j + 7) if p[q] > mid), j) / 100


def even(x, ratio, win=1.5):
    """把响度的起伏压小：0 不动，1 完全拉平。用在很静、忽有忽无的片段上，免得中间听不见。"""
    blk = int(0.05 * SR)
    nb = len(x) // blk
    e2 = np.mean(x[: nb * blk].reshape(nb, blk) ** 2, axis=1)
    k = max(1, int(win / 0.05))
    e = np.sqrt(np.convolve(np.pad(e2, k, mode="edge"), np.ones(k) / k, mode="same")[k:-k]) + 1e-9
    ref = np.sqrt(np.mean(e2))
    return x * np.interp(np.arange(len(x)), (np.arange(nb) + 0.5) * blk, (np.maximum(e, 0.03 * ref) / ref) ** -ratio)


def amp(d):
    return 10 ** (d / 20)


MUSIC = np.zeros((2, N))


def lay(x, t0, t1, off=0.0, fin=1.5, fout=1.5, level=-20.0, flat=0.0, ramp=None, norm=True, name=""):
    """把片段的 [off, off + t1 - t0] 铺到 t0–t1，这一段的均方根定在 level（dBFS）。
    flat：把响度起伏压小多少；ramp=(起点的比例, 指数)：再套一条从小到大的渐强。"""
    if x is None:
        return
    seg = x[int(off * SR): int((off + t1 - t0) * SR)]
    if flat:
        seg = even(seg, flat)
    if norm:
        seg = seg / (np.sqrt(np.mean(seg ** 2)) + 1e-12)
    t = np.arange(len(seg)) / SR
    env = smooth(t / max(fin, 1e-3)) * (1 - smooth((t - (len(seg) / SR - fout)) / max(fout, 1e-3)))
    if ramp is not None:
        env *= ramp[0] + (1 - ramp[0]) * (t / t[-1]) ** ramp[1]
    put(MUSIC, widen(seg * env), t0, amp(level))
    print(f"  配乐 {name}: {t0:6.2f}–{t0 + len(seg) / SR:6.2f} s，取片段的 {off:5.2f} s 起，{level:.0f} dBFS", flush=True)


if os.environ.get("DROPLET_SCORE") == "musicgen":
    # 各段的调是量出来的（tools/clips 里这几个文件）：开场 A 大调 → 出发前的低音升两个半音到 D → 战役 D 小调 → 余烬 D。
    # A 是 D 的属音，所以从开场到战役是"属 → 主"；战役和哀歌同一个主音，接得上。换了片段要重新量。
    print("铺配乐……", flush=True)
    T_CUT1 = 5.6                                             # 腹下掠飞 → 日出剪影的那一刀
    f2 = load("f2")
    if f2 is not None:                                       # 开场：前五秒半是铺垫，切到日出的那一帧整个乐队进来；切到水滴的那一帧掐断，只留大厅的余响
        lay(f2, 0.0, T_DROP + 0.02, off=onset(f2, 14.5, 16.0) - T_CUT1, fin=0.5, fout=0.05, level=-16, name="f2 舰队")
    lay(load("d1", air=1.0), T_DROP - 0.4, T_IGNITE + 1.0, fin=2.5, fout=2.5, level=-24, flat=0.6, name="d1 水滴")       # 冷、静、不祥
    lay(load("d2", semi=2, air=0.6), T_AIM, T_STRIKE + 0.03, off=6.0, fin=2.0, fout=0.05, level=-17, ramp=(0.3, 1.6), name="d2 光环·出发")   # 越来越紧，第一艘被击穿的那一帧掐断
    b1 = load("b1", lo=45, air=0.6)
    if b1 is not None:                                       # 战鼓：第一个火球炸开的那一帧砸进来（之前一秒多只有击穿的声音）
        lay(b1, float(BOOMS[0]) - 0.03, 70.8, off=onset(b1, 3.0, 6.0) - 0.03, fin=0.03, fout=2.6, level=-16, name="b1 战鼓")
    b2 = load("b2")
    if b2 is not None:                                       # 乐队的长和弦：每四秒砸一下。第一下对在第 22 艘（特写的那艘）炸开的那一帧
        o2 = onset(b2, 1.5, 3.5)
        seg = b2[int((o2 - 0.03) * SR):]
        seg = seg / np.sqrt(np.mean(seg ** 2))
        top = filt(seg, 240, 0, 2)                           # 战鼓在的时候只用 240 Hz 以上：它的低音和战鼓的 D 差半个音，会打架
        t0 = float(BOOMS[22]) - 0.03
        lay(top, t0, 78.5, fin=0.03, fout=3.0, level=-16, norm=False, name=f"b2 乐队（片段的 {o2:.2f} s 对到 {t0 + 0.03:.2f} s）")
        lay(seg - top, 68.2, 78.5, off=68.2 - t0, fin=2.6, fout=3.0, level=-16, norm=False, name="b2 乐队的低音（战鼓退了才进）")
    lay(load("l2", air=0.5), 78.0, 99.9, off=2.5, fin=3.0, fout=2.0, level=-23, flat=0.5, name="l2 余烬")               # 哀歌

else:
    print("演奏 V2 管弦乐……", flush=True)
    MUSIC = score.compose(float(BOOMS[0]), float(BOOMS[22]), TB_A)
    # 弱音段保住弓毛和琴弦的纹理，爆炸段只抬乐队，不推高所有声部。
    ride_db = np.interp(tk, [0, 11.6, 13, 40, 44, 46, 48, 68, 71, 80, 83, 98],
                           [1, 1, 5.5, 5.5, 0, 0, 1.8, 1.8, 0, 0, 2.5, 3.5])
    MUSIC *= 10 ** (ride_db / 20)

    # 贴舰的低频摩擦和金属泛音来自鼓皮、锣边实录。分开控制传到机位的直达声与船体的低频尾音。
    hull = score.Orchestra(DUR)
    for start, duration, pitch, level in [(0.2, 5.4, -13, -25), (44.2, 2.2, -9, -29),
                                          (51.05, 2.47, -17, -26), (66.5, 3.7, -5, -25), (76.4, 4.6, -11, -28)]:
        hull.play("rub", start, duration, pitch, level, 0.22, 0.32)
    for k in (0, 22, KA):
        hull.play("scrape", HITS[k], 1.15, -14, -21, 0.01, 0.51)
        hull.play("gong", HITS[k] + 0.019, 1.86, -19, -26, 0.01, 1.12)
    AIR += hull.finish()
    del hull


# 飞掠声沿银线与碎片方向穿过听场。用路程变化重采样，同步改变声像与高频衰减。
def pass_by(center, duration, direction, level, seed):
    t = tt(duration)
    offset = t - duration / 2
    radius = np.hypot(offset, duration * 0.085)
    pan = direction * 0.88 * offset / radius
    source = band(np.random.default_rng(seed), len(t), 130, 5700, wide=False)[0]
    moving = np.interp(t - 0.38 * (radius - radius[0]), t, source)
    distance = radius.min() / radius
    body = filt(moving, 90, 860)
    air = filt(moving, 860, 5200)
    signal = (body + 0.42 * air * distance) * distance ** 1.48 * np.sin(np.pi * t / duration)
    stereo = np.sqrt([1 - pan, 1 + pan]) * signal
    put(SFX, stereo, center - duration / 2, level)


for i, (center, duration, direction, level) in enumerate([
    (3.77, 2.7, -1, 0.049), (T_STRIKE, 0.42, -1, 0.17),
    (48.83, 1.18, 1, 0.087), (HITS[22], 0.37, 1, 0.2),
    (58.17, 0.73, -1, 0.085), (61.1, 0.86, -1, 0.12),
    (T_LASER, 0.52, 1, 0.105), (TH_A, 0.43, 1, 0.17), (T_LEAVE, 1.42, -1, 0.075),
]):
    pass_by(center, duration, direction, level, 2600 + i)

# =====================================================================================
# 混响、总线、限幅
# =====================================================================================

def limit(x, thr=0.84, look=0.004, rel=0.12):
    """提前量 4 毫秒的限幅器：峰值超过 thr 的地方把音量按下去，过后 0.12 秒慢慢放回来。不产生失真。"""
    blk = 48                                                   # 1 毫秒一格
    nb = x.shape[1] // blk
    pk = np.abs(x[:, : nb * blk]).max(axis=0).reshape(nb, blk).max(axis=1)
    w = int(look * SR / blk) + 1
    ext = np.concatenate([pk, np.zeros(w)])
    need = np.minimum(1.0, thr / np.maximum(np.max(np.stack([ext[i:i + nb] for i in range(w + 1)]), axis=0), 1e-9))
    g, cur, keep = np.empty(nb), 1.0, float(np.exp(-blk / SR / rel))
    for i in range(nb):
        cur = min(need[i], 1 - (1 - cur) * keep)
        g[i] = cur
    gain = np.interp(np.arange(x.shape[1]), (np.arange(nb) + 0.5) * blk, g)
    return x * gain, gain


# 特写那一艘（第 22 艘）被击穿、炸开的两下，别的声音要让开。
# 不让的话，前面二十来艘的爆炸和战鼓已经把音量顶到限幅器上了，这两下量出来只比前后高 0–1 dB，等于没有：大声是比出来的。
# 击穿：别的音效提前 0.08 秒让到三分之一，配乐让到六成，过后回来。
# 爆炸：从它之前 0.45 秒起，别的音效和配乐一起收下去（鼓停了一拍），最后不到 0.1 秒几乎是空的；
#       炸开的那一帧配乐原样回来——乐队的那一下大和弦本来就对在这一帧。
TH22, TB22 = float(HITS[22]), float(BOOMS[22])
duck = dip(TH22, 0.35, 0.08, 0.25, 0.7) * dip(TB22 - 0.15, 0.25, 0.3, 0.65, 1.2)
SFX *= duck
AIR *= duck
MUSIC *= dip(TH22, 0.6, 0.08, 0.2, 0.5) * (1 - 0.7 * smooth((tk - (TB22 - 0.45)) / 0.3) * (1 - smooth((tk - (TB22 - 0.04)) / 0.03)))
# 66.5–70.5 秒骑着的那一艘被击穿：同样让一下，轻一些（别的音效让到四成，配乐七成），切走的那一帧回到原样
duck_a = dip(TH_A, 0.4, 0.08, 0.2, SHOT_A[1] - TH_A - 0.2)
SFX *= duck_a
AIR *= duck_a
MUSIC *= dip(TH_A, 0.7, 0.08, 0.2, SHOT_A[1] - TH_A - 0.2)
MUSIC *= (1 - 0.1 * swell(tk, SHOT_A[0] + 0.3, SHOT_A[0] + 0.5, TH_A, SHOT_A[1])) * PASS_DIP     # 切进来的那一下大和弦不动；之后略收一点，每一轮爆炸再让一下，切走时回来
AIR *= PASS_DIP
SFX += HERO

print("混响、限幅……", flush=True)
sfx_wet = reverb(filt(SFX, lo=120), make_ir(3.0, 1.1, 4.0, 2)) * 0.26        # 音效的空间：大、暗
mus_wet = reverb(filt(MUSIC, lo=160), make_ir(3.4, 1.7, 4.5, 1)) * 0.42      # 配乐的大厅
STEMS = {"配乐": MUSIC + mus_wet, "音效": SFX + sfx_wet, "环境": AIR}
# 远景过渡到耳鸣般的安静，再让弦乐进入。中低频以下向中间收，给两侧的弓弦与飞掠声让位。
sfx_gain = 0.73 * dip(70.64, 0.38, 0.12, 0.92, 2.55)
STEMS["音效"] *= sfx_gain
STEMS["环境"] *= 0.84
mix = sum(STEMS.values())
side_low = filt((mix[0] - mix[1]) * 0.5, hi=105)
mix[0] -= side_low
mix[1] += side_low
mix = filt(mix, lo=26, hi=18000, order=4)      # 18 kHz 以上不要：听不见，只会在两个采样之间顶出尖峰
mix *= 1 - smooth((tk - 98.3) / 1.5)                           # 画面 98.5 秒起转黑，声音跟着收
raw_peak = float(np.abs(mix).max())
mix, held = limit(mix)
held = 20 * np.log10(held)
a = np.abs(mix)
mix = np.sign(mix) * np.where(a < 0.7, a, 0.7 + 0.25 * np.tanh((a - 0.7) / 0.25))   # 0.7 以下不动，以上软压到 0.95
true_peak = float(np.abs(resample_poly(mix, 4, 1, axis=1)).max())      # 真峰值：四倍采样率下看两个采样之间
mix *= 10 ** (-1.0 / 20) / true_peak                                   # 定在 -1 dBTP，转成 AAC 不会削顶

# ---------- 写文件，报数 ----------

out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "assets", "sound.wav")
a0, a1 = (float(sys.argv[2]), float(sys.argv[3])) if len(sys.argv) > 3 else (0.0, DUR)
seg = mix[:, int(a0 * SR): int(a1 * SR)].copy()
if (a0, a1) != (0.0, DUR):                                     # 小样：头尾各收 0.4 秒
    ts = np.arange(seg.shape[1]) / SR
    seg *= smooth(ts / 0.4) * (1 - smooth((ts - (seg.shape[1] / SR - 0.4)) / 0.4))
pcm = np.clip(np.round(seg.T * 32767 + rng.uniform(-0.5, 0.5, seg.T.shape) + rng.uniform(-0.5, 0.5, seg.T.shape)), -32768, 32767).astype("<i2")
with wave.open(out, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())

SECTIONS = ((0, 5.6, "腹下掠飞"), (5.6, 12, "日出·片名"), (12, 26, "水滴"), (26, 38, "推近"), (38, 42, "瞄准·光环"), (42, 46, "出发"), (46, 51, "头几艘"),
            (51, 53, "舷侧"), (53, 54.9, "击穿特写"), (54.9, 58, "第一队列"), (58, 66.5, "火往上烧"), (66.5, 70.5, "逃"), (70.5, 76.4, "烧完"),
            (76.4, 81, "逃出两艘"), (81, 91, "毫发无损"), (91, 100, "片尾"))
print(f"{out}  {a0:.1f}–{a1:.1f} s  采样峰值 {db(np.abs(mix).max()):.1f} dBFS，真峰值 -1.0 dBTP（限幅前 {db(raw_peak):.1f}，限幅器最深压了 {held.min():.1f} dB，全片 {100 * np.mean(held < -3):.1f}% 的时间压了 3 dB 以上）")
print(f"最后一艘被击穿 {LAST:.2f} s；单独放出来的击穿 {played[0]} 次、爆炸 {played[1]} 次（共 {NH} 艘，其余并进连成一片的那层）")
print("  段落              总RMS   峰值 | 配乐   音效   环境 | <60   60-250  250-2k   >2k  (各频段占的能量, dB)")
for s0, s1, name in SECTIONS:
    sg = mix[:, int(s0 * SR):int(s1 * SR)]
    sp = np.abs(np.fft.rfft(sg, axis=1)) ** 2
    f = np.fft.rfftfreq(sg.shape[1], 1 / SR)
    tot = sp.sum() + 1e-30
    bands = [10 * np.log10(sp[:, (f >= lo) & (f < hi)].sum() / tot + 1e-12) for lo, hi in ((0, 60), (60, 250), (250, 2000), (2000, 24001))]
    hd = held[int(s0 * SR):int(s1 * SR)]
    print(f"  {s0:5.1f}-{s1:5.1f} {name:<8} {db(rms(mix, s0, s1)):6.1f} {db(peak(mix, s0, s1)):6.1f} | " + " ".join(f"{db(rms(v, s0, s1)):6.1f}" for v in STEMS.values()) + " | " + "  ".join(f"{v:6.1f}" for v in bands) + f" | 限幅 平均 {hd.mean():5.1f} 最深 {hd.min():5.1f}")


def tonal(x, a=0.0, b=None):
    """最突出的一根谱线比附近的中位数高出多少 dB：噪声 12 上下，带共振的金属声二三十，合成器的长音 40 以上。"""
    seg = x.mean(axis=0)[int(a * SR): int(b * SR) if b else None]
    sp = np.abs(np.fft.rfft(seg * np.hanning(len(seg)))) ** 2
    f = np.fft.rfftfreq(len(seg), 1 / SR)
    sp = sp[(f > 60) & (f < 8000)]
    return float(10 * np.log10((sp / (median_filter(sp, size=301, mode="nearest") + 1e-30)).max()))


def flatness(x):
    """频谱平坦度（0–1）：1 是白噪声，接近 0 是几根谱线。"""
    sp = np.abs(np.fft.rfft(x.mean(axis=0))) ** 2
    f = np.fft.rfftfreq(x.shape[1], 1 / SR)
    sp = sp[(f > 60) & (f < 8000)] + 1e-20
    return float(np.exp(np.mean(np.log(sp))) / np.mean(sp))


print("  特写那一艘（第 22 艘）前后各路的 RMS（dBFS，限幅之前）：  配乐  别的音效  这一艘 | 成品")
HERO *= sfx_gain
other = STEMS["音效"] - HERO
for name, a, b in (("击穿前 0.4 秒", TH22 - 0.4, TH22 - 0.03), ("击穿后 0.3 秒", TH22, TH22 + 0.3), ("爆炸前 1–0.5 秒", TB22 - 1.0, TB22 - 0.5), ("爆炸前 0.4–0.1 秒", TB22 - 0.4, TB22 - 0.1), ("爆炸前 0.1 秒", TB22 - 0.1, TB22 - 0.005), ("爆炸后 0.3 秒", TB22, TB22 + 0.3), ("爆炸后 0.3–1 秒", TB22 + 0.3, TB22 + 1.0)):
    print(f"    {name:<14} {db(rms(STEMS['配乐'], a, b)):6.1f} {db(rms(other, a, b)):6.1f} {db(rms(HERO, a, b)):6.1f} | {db(rms(mix, a, b)):6.1f}")
print("  66.5–70.5 秒骑着的那一艘（第 %d 艘）：四轮火从旁边经过，然后它自己被击穿。各路的 RMS（dBFS，限幅之前）：  配乐  别的音效  这一艘  环境 | 成品" % KA)
marks = [("切进来", SHOT_A[0] + 0.05, SHOT_A[0] + 0.4)]
for i, g in enumerate(PASSES):
    marks.append((f"第 {i + 1} 轮 {g[0][0]:.2f} s（{len(g)} 艘，最近 {min(x[1] for x in g):.0f}，偏{'右' if np.mean([x[2] for x in g]) > 0 else '左'} {abs(np.mean([x[2] for x in g])):.2f}）", g[0][0], g[0][0] + 0.3))
    marks.append(("  过后", g[0][0] + 0.4, g[0][0] + 0.7))
marks += [("击穿前 0.1 秒", TH_A - 0.16, TH_A - 0.06), ("击穿后 0.3 秒", TH_A, TH_A + 0.3), ("切走后 0.4 秒", SHOT_A[1], SHOT_A[1] + 0.4)]
for name, a, b in marks:
    if b <= SHOT_A[1] + 0.5:
        print(f"    {name:<44} {db(rms(STEMS['配乐'], a, b)):6.1f} {db(rms(other, a, b)):6.1f} {db(rms(HERO, a, b)):6.1f} {db(rms(STEMS['环境'], a, b)):6.1f} | {db(rms(mix, a, b)):6.1f}")
print("  76.4–81 秒骑着\"青铜时代\"号：这一段里爆炸的艘数 %d，离镜头 %.0f–%.0f" % ((lambda d: (len(d), min(d), max(d)))([away(k, float(BOOMS[k])) for k in range(NH) if BOOMS[k] >= SHOT_B[0]])))
print("  音效本身（不含配乐、混响）：")
for name, x in (("爆炸·贴着镜头", HERO_BOOM), ("爆炸·一般", EXPLO[0]), ("击穿·贴着镜头", HERO_PIERCE), ("击穿·一般", PIERCE[0]), ("发动机·贴着镜头", engine(1999, 4.0))):
    m = x.shape[1] // 480 * 480
    e = np.sqrt(np.mean(x[:, :m].reshape(2, -1, 480) ** 2, axis=(0, 2)))
    below = e < e.max() * 10 ** (-30 / 20)
    below[: int(np.argmax(e))] = False
    t30 = (np.argmax(below) - np.argmax(e)) / 100 if below.any() else float("nan")
    print(f"    {name}：长 {x.shape[1] / SR:.1f} s，从最响掉 30 dB 用 {t30:.2f} s，最突出的谱线高出周围 {tonal(x):.0f} dB，平坦度 {flatness(x):.2f}")

if os.environ.get("TRACE"):                                    # 每 0.05 秒一行：各路限幅之前的 RMS、成品的 RMS、成品里 1 kHz 以上的 RMS
    a, b = (float(v) for v in os.environ["TRACE"].split(","))
    hi = filt(mix, lo=1000)
    print(f"  {a}–{b} s 每 0.05 秒（dBFS）：   配乐  别的音效  特写的  环境 | 成品  成品>1k  限幅")
    for t0 in np.arange(a, b - 1e-9, 0.05):
        print(f"    {t0:6.2f}  {db(rms(STEMS['配乐'], t0, t0 + 0.05)):6.1f} {db(rms(other, t0, t0 + 0.05)):6.1f} {db(rms(HERO, t0, t0 + 0.05)):6.1f} {db(rms(STEMS['环境'], t0, t0 + 0.05)):6.1f} | {db(rms(mix, t0, t0 + 0.05)):6.1f} {db(rms(hi, t0, t0 + 0.05)):6.1f} {held[int(t0 * SR):int((t0 + 0.05) * SR)].min():5.1f}")
