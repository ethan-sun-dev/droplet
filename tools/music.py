"""《水滴：末日战役》V2 的配乐素材：用本地 MusicGen（facebook/musicgen-small）生成管弦乐片段。

在仓库根目录下运行（先装 requirements-music.txt；第一次会从 Hugging Face 下载模型，约 2 GB）：
    python tools/music.py            → tools/clips/*.wav（已有的跳过）
    python tools/music.py b1 b2      → 只生成这几段

每段约 30 秒、32 kHz 单声道；同一个种子每次生成的结果一样。拼接、铺到全片、加混响和声场在 tools/sound.py 里做。
注意：同一个种子只在同一台机器、同样的设备（mps / cpu / cuda）和同样的 torch 版本上才生成一样的结果。
换一台机器生成的配乐会完全不同，tools/sound.py 里按原片段量好的调和对点就对不上，需要重新挑段、重新量。
模型 facebook/musicgen-small 的权重按 CC BY-NC 4.0 授权，用之前看清它的条款。
"""
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

import soundfile as sf  # noqa: E402
import torch  # noqa: E402
from transformers import AutoProcessor, MusicgenForConditionalGeneration  # noqa: E402

# 四种情绪：舰队（庄严、宏大）、水滴（冷、静、不祥）、战役（末日、压倒性的）、余烬（哀歌）
FLEET = "majestic epic orchestral film score, grand slow brass chorale, soaring strings, deep timpani hits, solemn and awe-inspiring, huge symphony orchestra, wide concert hall reverb, 60 bpm"
DROP = "dark ominous orchestral underscore, eerie high sustained strings, deep low drone, cold and mysterious, sparse, slowly building tension, no drums, no melody"
BATTLE = "epic apocalyptic orchestral battle music, massive pounding war drums and timpani, relentless low brass and cello ostinato, full choir, tragic and overwhelming, huge symphony orchestra, 120 bpm"
LAMENT = "mournful slow orchestral lament, low strings and distant wordless choir, desolate, tragic aftermath, very slow, wide concert hall reverb, no drums"
CLIPS = [("b1", BATTLE, 511), ("f1", FLEET, 521), ("b2", BATTLE, 512), ("f2", FLEET, 522), ("d1", DROP, 531), ("l1", LAMENT, 541), ("b3", BATTLE, 513), ("d2", DROP, 532), ("l2", LAMENT, 542)]

only = sys.argv[1:]
dev = os.environ.get("MUSIC_DEVICE") or ("mps" if torch.backends.mps.is_available() else "cpu")
proc = AutoProcessor.from_pretrained("facebook/musicgen-small")
model = MusicgenForConditionalGeneration.from_pretrained("facebook/musicgen-small").to(dev)
sr = model.config.audio_encoder.sampling_rate
out_dir = os.path.join(HERE, "clips")
os.makedirs(out_dir, exist_ok=True)
for name, prompt, seed in CLIPS:
    if only and name not in only:
        continue
    out = os.path.join(out_dir, f"{name}.wav")
    if os.path.exists(out):
        print("skip", out, flush=True)
        continue
    torch.manual_seed(seed)
    t0 = time.time()
    inputs = proc(text=[prompt], padding=True, return_tensors="pt").to(dev)
    with torch.no_grad():
        audio = model.generate(**inputs, do_sample=True, guidance_scale=3.0, max_new_tokens=1500)
    wav = audio[0, 0].float().cpu().numpy()
    sf.write(out, wav, sr)
    print(f"wrote {out} {len(wav) / sr:.1f}s in {time.time() - t0:.0f}s on {dev}", flush=True)
print("done", flush=True)
