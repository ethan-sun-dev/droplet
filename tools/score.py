"""V2 原创配乐。取用 VSCO 2 Community Edition 的单音录音（CC0），缓存到本地。"""
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import quote
from urllib.request import urlopen

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, resample_poly

REV = '440300901dfe9275fd84e0b7763af1f8443ae62e'
BASE = f'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/{REV}/'
CACHE = Path(__file__).resolve().parent / 'clips' / REV
SR = 48000

# 每部乐器只取乐谱用到的音域。键是实测的 MIDI 音高，短弓交替用两次演奏。
SECTIONS = {
    'bass': ('Strings/Solo Contrabass/SusVib/BKCtbss_SusVib_{}_v3_rr1', {31:'G0', 36:'C1', 38:'D1'}),
    'cello': ('Strings/Cello Section/susvib/susvib_{}_v3_1', {36:'C1', 43:'G1', 50:'D2', 57:'A2', 60:'C3'}),
    'bow': ('Strings/Cello Section/spic/spic_{}_v2_RR', {36:'C1', 43:'G1', 50:'D2'}),
    'trem': ('Strings/Viola Section/trem/Violas_trem_{}_v2_rr1', {55:'G2', 62:'D3', 69:'A3'}),
    'violins': ('Strings/Violin Section/susVib/VlnEns_susVib_{}_v2', {62:'D3', 69:'A3', 72:'C4', 79:'G4', 86:'D5'}),
    'spiccato': ('Strings/Violin Section/Spic/VlnEns_Spic_{}_v2_rr', {57:'A2', 62:'D3', 69:'A3'}),
    'horn': ('Brass/F Horn/sus/MOHorn_sus_{}_v2_1', {46:'A#1', 50:'D2', 57:'A2', 60:'C3'}),
    'brass': ('Brass/Tenor Trombone/sus/tenortbn_sus_{}_v3_1', {39:'D#1', 41:'F1', 50:'D2'}),
    'harp': ('Strings/Harp/KSHarp_{}_mf', {38:'D2', 55:'G3', 62:'D4', 69:'A4', 76:'E5'}),
}
PERC = {
    'drum':'BDrumNewhit_v7_rr1_Sum', 'skin':'BDrumNewhit_v5_rr2_Sum',
    'timp':'Timpani/Timpani1_Hit_v3_rr1_Sum', 'gong':'gongHit_f',
    'cymbal':'susCymb1-hit_f_rr1', 'bowed':'susCymb1-bow-1',
    'rub':'bassdrum_rub2_v1', 'scrape':'gongscrape_mf',
}


def samples():
    for name, (pattern, roots) in SECTIONS.items():
        for note, label in roots.items():
            for rr in ('1', '2') if name in ('bow', 'spiccato') else ('',):
                yield (name, note, rr), pattern.format(label) + rr + '.wav'
    for name, label in PERC.items():
        yield (name, 0, ''), 'Percussion/' + label + '.wav'


FILES = dict(samples())


def fetch(path):
    dest = CACHE / path
    if dest.is_file():
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(3):
        try:
            with urlopen(BASE + quote(path), timeout=35) as response:
                data = response.read()
            with NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
                tmp.write(data)
            try:
                sf.info(tmp.name)
                Path(tmp.name).replace(dest)
            finally:
                Path(tmp.name).unlink(missing_ok=True)
            return dest
        except OSError:
            if attempt == 2:
                raise


def prepare():
    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(fetch, FILES.values()))


# 按声部保留录音本身的立体声宽度，低频乐器靠中间，小提琴和大提琴分坐两侧。
PAN = dict(bass=0.09, cello=0.31, bow=0.34, trem=-0.12, violins=-0.34, spiccato=-0.41,
           harp=-0.26, horn=-0.16, brass=0.2, timp=0.18, cymbal=0.35, gong=-0.22)


@lru_cache(maxsize=48)
def recording(key):
    x, rate = sf.read(fetch(FILES[key]), always_2d=True, dtype='float32')
    x = x[:, :2].T
    if rate != SR:
        x = resample_poly(x, SR, rate, axis=1)
    # 以最响的 50 毫秒为参照，避免长尾和静音改变乐器之间的电平。
    frames = x.shape[1] // 2400
    power = (x[:, :frames * 2400].reshape(-1, 2400) ** 2).mean(axis=1)
    return x / max(np.sqrt(power.max()), 1e-7)


class Orchestra:
    def __init__(self, duration):
        self.bus = np.zeros((2, round(duration * SR)))
        self.rng = np.random.default_rng(4107)
        self.last = {}

    def play(self, name, start, dur, pitch, db, attack=0.06, release=0.24, reverse=False):
        """音高用 MIDI 音号，打击乐用相对录音的半音偏移，时间单位为秒。"""
        key = 0
        rr = ''
        if name in SECTIONS:
            roots = SECTIONS[name][1]
            key = min(roots, key=lambda n: abs(n - pitch))
        if name in ('bow', 'spiccato'):
            rr = self.last[name] = '2' if self.last.get(name) == '1' else '1'
        x = recording((name, key, rr))
        rate = 2 ** ((pitch - key) / 12)
        start_i = round(start * SR)
        n = min(round(dur * SR), int((x.shape[1] - 1) / rate), self.bus.shape[1] - start_i)
        t = np.arange(n) / SR
        positions = np.arange(n) * rate
        if reverse:
            positions = positions[::-1]
        lo = positions.astype(int)
        frac = positions - lo
        signal = x[:, lo] * (1 - frac) + x[:, lo + 1] * frac
        env = np.minimum(t / attack, 1) * np.minimum((n / SR - t) / release, 1)
        env = env * env * (3 - 2 * env)
        pan = PAN.get(name, 0.0)
        gain = 10 ** (db / 20) * np.sqrt([1 - pan, 1 + pan])
        self.bus[:, start_i:start_i+n] += signal * env * gain[:, None]

    def chords(self, sequence, level=0):
        for start, dur, low, mid, high in sequence:
            self.play('bass', start, dur, low, level - 25, 0.38, 0.54)
            self.play('cello', start + 0.045, dur, mid, level - 27, 0.42, 0.5)
            for i, note in enumerate(high):
                self.play('violins', start + 0.09 * i, dur, note, level - 33 - i, 0.62, 0.61)

    def hit(self, t, level):
        self.play('drum', t, 3.1, -3, level - 20, 0.001, 0.85)
        self.play('timp', t + 0.019, 1.75, -3.3, level - 25, 0.001, 0.52)

    def finish(self):
        return sosfilt(butter(2, [32, 15200], 'bandpass', fs=SR, output='sos'), self.bus)


def compose(first, rupture, last_close):
    prepare()
    orchestra = Orchestra(100)
    play = orchestra.play
    # 序奏。圆号的 D–A–E 动机随双环舰露出，最后由竖琴倒序回应。
    orchestra.chords([(0, 5.95, 31, 50, [69]), (5.43, 3.77, 38, 45, [62, 69, 76]),
                      (8.72, 3.26, 34, 53, [65, 69, 74])], level=1)
    play('rub', 0.05, 5.65, -7, -29, 0.7, 0.7)
    play('cymbal', 1.8, 3.8, -6, -31, 0.6, 0.02, reverse=True)
    orchestra.hit(5.6, -2)
    play('gong', 5.6, 6.4, -2, -29, 0.012, 1.1)
    for start, pitch, dur in [(2.1, 50, 3.66), (5.51, 57, 3.5), (8.87, 64, 3.12)]:
        play('horn', start, dur, pitch, -23, 0.29, 0.24)
    play('brass', 5.56, 3.25, 38, -28, 0.16, 0.55)
    # 镜面。弓擦金属的泛音在弦乐之间游走，几处短静默留给空间尾音。
    for start, pitch, dur, db in [(12.1, 76, 6, -31), (18.95, 69, 7, -29), (25.9, 62, 7, -28),
                                   (31.8, 57, 5, -33), (35.9, 50, 4, -31)]:
        play('harp', start, dur, pitch, db, 0.012, 1.2)
    play('bowed', 12.15, 12.2, -4.6, -36, 2.5, 2.8)
    play('violins', 14.2, 7.3, 81, -39, 2.3, 2.6)
    play('bass', 16.9, 9.5, 26, -28, 2.9, 2.2)
    play('cello', 20.1, 7.4, 45, -33, 2.8, 2.3)
    play('trem', 24.3, 8.4, 62, -40, 2.1, 2.6)
    play('bowed', 26, 11.7, -16.4, -34, 3.2, 1.4, reverse=True)
    play('bass', 27.6, 10, 27, -28, 2, 2.1)
    play('violins', 30.2, 8.8, 82, -36, 3.7, 1.55)
    play('scrape', 33.5, 6.5, -8, -35, 1.7, 1.25)
    # 转向时声部依次收拢到半音，第一处穿透前把乐队抽掉。
    for i, (part, note) in enumerate([('bass', 26), ('cello', 45), ('trem', 58), ('violins', 69),
                                       ('horn', 51), ('brass', 38), ('violins', 82)]):
        start = 37.4 + i * 0.93
        play(part, start, 46 - start, note, -27 if i < 3 else -29, (46 - start) * 0.86, 0.06)
    play('cymbal', 42.0, 3.93, -2, -25, 0.55, 0.025, reverse=True)
    # 前八艘的 0.75 秒节拍，随后短弓以 3+3+2 分组，重音对准剪辑点。
    orchestra.hit(first, 0)
    play('cymbal', first, 4.4, -4, -28, 0.002, 1.9)
    for i in range(8):
        t = first + i * 0.75
        play('bow', t, 0.66, [38, 38, 45, 41][i % 4], -22, 0.004, 0.18)
        play('spiccato', t + 0.37, 0.56, [62, 69, 65, 63][i % 4], -28, 0.006, 0.2)
        if i % 2 == 0:
            play('horn', t, 1.46, [50, 53, 58, 57][i//2], -24, 0.12, 0.3)
    orchestra.chords([(first, 3.3, 38, 45, [65, 69]), (50.38, 3.72, 34, 41, [62, 70])])
    cuts = [rupture, 57.1, 60.5, 62.4, 64.45, 66.5, 68.5, last_close]
    harmony = [(38, 57, 65), (34, 58, 62), (31, 55, 70), (39, 55, 67),
               (33, 57, 64), (38, 53, 69), (34, 55, 70)]
    for bar, (root, top, lead) in enumerate(harmony):
        start = cuts[bar]
        dur = cuts[bar+1] - start
        orchestra.hit(start, -1)
        play('brass', start, dur, root, -25, 0.042, 0.38)
        play('horn', start + 0.018, dur, top, -23, 0.095, 0.28)
        play('violins', start, dur + 0.15, lead + 12, -29, 0.16, 0.48)
        play('trem', start, dur + 0.1, lead, -30, 0.08, 0.4)
        for j in range(8):
            time = start + dur * j / 8 + orchestra.rng.uniform(-0.007, 0.007)
            accent = j in (0, 3, 6)
            play('bow', time, 0.5, root + [0, 12, 7, 0, 7, 12, 0, 7][j], -22 if accent else -27, 0.004, 0.15)
            if accent:
                play('skin', time, 0.73, -1 if j else -4, -25, 0.001, 0.31)
            if bar >= 2 or j % 2:
                play('spiccato', time + 0.015, 0.42, top if accent else lead, -26 if accent else -30, 0.006, 0.16)
    # 远景让鼓点消失，最后两艘远去时回到开场的圆号，只剩弦乐回答。
    orchestra.hit(last_close, 0)
    play('gong', last_close, 8.6, -7, -24, 0.015, 2)
    orchestra.chords([(last_close, 3.58, 31, 46, [62, 69, 74]), (73.62, 3.24, 34, 53, [62, 69, 77]),
                      (76.3, 4.74, 38, 45, [65, 69, 76])], level=1)
    for t, key, dur in [(70.55, 50, 3.4), (73.57, 57, 3.1), (76.32, 53, 4.55)]:
        play('horn', t, dur, key, -23, 0.36, 0.66)
    orchestra.chords([(81.1, 5.98, 34, 53, [69, 74]), (86.4, 4.97, 36, 55, [64, 74]),
                      (90.87, 8.23, 26, 45, [62, 76])], level=-6)
    for t, pitch, dur in [(81.3, 62, 3.4), (84.3, 60, 2.4), (86.4, 57, 3.5), (89.5, 53, 2.5), (91.5, 50, 6.7)]:
        play('cello', t, dur, pitch, -29, 0.43, 0.67)
    for t, pitch in [(81.12, 76), (86.04, 69), (91.25, 62), (95.55, 50)]:
        play('harp', t, 6.5, pitch, -30, 0.008, 1.4)
    return orchestra.finish()


def coda():
    orchestra = Orchestra(8)
    orchestra.chords([(0, 7.9, 26, 45, [62, 69])], level=-6)
    for start, pitch in [(0.25, 50), (1.7, 57), (3.1, 64), (4.3, 62)]:
        orchestra.play('harp', start, 4, pitch, -29, 0.013, 1.1)
    return orchestra.finish()
