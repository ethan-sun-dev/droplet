# droplet · 水滴：末日战役

**中文** | [English](README.en.md)

**一支 100 秒的 3D 科幻短片，画面和音效全部由 AI 写代码生成，没用视频生成模型。**

根据刘慈欣《三体Ⅱ：黑暗森林》中“末日战役”一段情节改编：人类的两千多艘恒星级战舰排成一面墙，被一枚 3.5 米长、没有武器的镜面水滴一艘一艘撞穿。

> 代码 MIT，原创内容 CC BY 4.0，可以商用。**但原著的故事、设定和名称不在授权范围内**：这是非官方的同人改编，公开发布或商用渲染出的视频前，原著的授权要自己解决。见 [许可](#许可)。

## 这支片子

- 两千多艘战舰全部程序生成：装甲板、板缝、百叶、炮塔、舷窗、做旧、舷号，经得起贴脸特写。没有一个外部模型文件。
- 水滴是镜面：里面映着银河、太阳和整支舰队；击穿处是白热的熔洞，热沿板缝漫开，再炸成聚变火球。
- 音效全部用 numpy 按物理过程合成（击穿、金属共振、爆炸、冲击波），每一声按离镜头的距离定音量和闷的程度。
- 每一句字幕、每个数字、每个舰名都对过原著，见 [SOURCES.md](SOURCES.md)。分镜和做法见 [BRIEF.md](BRIEF.md)。

## 自己渲染

仓库里不放成片，也不放配乐素材，下载代码后自己生成。

**需要：**

- Node.js 22.19 或更新、FFmpeg
- Python 3
- 渲染时要联网（第一次会自动下载 headless Chrome；动画库 GSAP 从 CDN 加载）
- 中文字体用的是 macOS 自带的苹方。在 Windows、Linux 上也能渲染，但中文会换成系统里别的字体。

**步骤：**

```bash
git clone https://github.com/ethan-sun-dev/droplet.git
cd droplet
python3 -m venv .venv
source .venv/bin/activate

# 1. 配乐素材：用本地 MusicGen 生成 9 段管弦乐（第一次会下载模型，约 2 GB）
pip install -r requirements-music.txt
python tools/music.py

# 2. 声音：拼配乐、合成音效、混音，生成 assets/sound.wav 和 assets/end.wav
pip install -r requirements.txt
python tools/sound.py
python tools/end_sound.py

# 3. 检查和预览（浏览器里拖时间轴看）
npm run check
npm run dev

# 4. 渲染，输出到 out/
npm run render:zh         # 中文正片 1920×1080，100 秒
npm run render:en         # 英文正片
npm run render:end        # 中文片尾（另有 render:end-en）
```

**关于配乐，先说清楚：** 同一个随机种子，只有在同一台机器、同样的设备（Apple 芯片 mps、cpu 或 cuda）和同样的 torch 版本上，MusicGen 才生成一样的音乐。原片的素材是在 Apple 芯片上生成的；换一台机器生成的会完全不同，`tools/sound.py` 里按原片段量好的调和对点就对不上，混出来的效果和原片不一样。想要原片的配乐，只能看原片。不想用 MusicGen，也可以把 `tools/clips/` 换成你有权使用的管弦乐片段，再按 `sound.py` 里的注释重新对点。

渲染时间看机器：正片 3000 帧，每帧拍 8 次取平均（运动模糊和抗锯齿），在一台 M4 MacBook 上约 24 分钟。

## 目录

```
index.html          中文正片入口：画布和叠在上面的字幕、舰名牌、计数
compositions/       英文正片 en.html、中文片尾 end.html、英文片尾 end-en.html
film.js             全部 3D：舰队、水滴、镜头表、击穿和爆炸、成片处理
ship.js             程序生成战舰
lookdev.js          看模型用的临时机位（平时是 null）
tools/
  music.py          用 MusicGen 生成配乐素材 → tools/clips/
  sound.py          合成音效、拼配乐、混音 → assets/sound.wav
  end_sound.py      片尾的声音 → assets/end.wav
  stage.sh          检查 compositions/ 里的入口
assets/vendor/three/  three.js r170（MIT）
BRIEF.md            这支片子讲什么、怎么做的
SOURCES.md          每个说法在原著里的出处、不能说的话、画面上的简化
```

## 用 AI 一起改

这支片子是和 AI 编程工具一起做的。想让 AI 帮你改，先让它读 [AGENTS.md](AGENTS.md)（英文 [AGENTS.en.md](AGENTS.en.md)）：里面写了工程的约定、HyperFrames 的已知坑和检查方法，任何模型都能用。

## 用到的工具

- [HyperFrames](https://hyperframes.heygen.com)：把 HTML 逐帧渲染成视频（固定版本 0.10.18）
- [three.js](https://threejs.org)：3D（r170，MIT 许可，文件随仓库附带）
- [GSAP](https://gsap.com)：字幕和版面动画
- [MusicGen](https://huggingface.co/facebook/musicgen-small)：配乐素材（模型权重 CC BY-NC 4.0）
- numpy、scipy、soundfile：合成和混音

## 许可

- **代码**：[MIT](LICENSE)
- **原创内容**（文档、分镜、为本片写的字幕、原创的画面设计）：[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **不在授权范围内**：
  - 原著的故事、设定、名称和片中引用的一句原文，权利归原著的权利人。本片是非官方同人改编，和作者、出版方及任何影视改编方都没有关系，也没有获得授权。
  - MusicGen 生成的配乐素材（不在仓库里）。模型权重按 CC BY-NC 4.0 授权，使用前自己看条款。
  - 第三方文件保留各自的许可（three.js 为 MIT）。

详见 [LICENSE](LICENSE)。
