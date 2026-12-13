# droplet · 水滴：末日战役

**中文** | [English](README.en.md)

**V2 是一支 100 秒的 3D 科幻短片。** 画面由代码逐帧渲染，原创配乐使用管弦乐器实录采样。

根据刘慈欣《三体Ⅱ：黑暗森林》中“末日战役”一段情节改编：人类的两千多艘恒星级战舰排成一面墙，被一枚 3.5 米长、没有武器的镜面水滴一艘一艘撞穿。

> 代码 MIT，原创内容 CC BY 4.0，可以商用。**但原著的故事、设定和名称不在授权范围内**：这是非官方的同人改编，公开发布或商用渲染出的视频前，原著的授权要自己解决。见 [许可](#许可)。

## 这支片子

- 2015 艘战舰分为五种外形。滑过舰腹后，双环舰从逆光里出现。第一艘被击穿的战舰有双塔舰桥，后面的特写能看到开放船坞、分叉舰艏和成排散热翼。
- 水滴是镜面：里面映着银河、太阳和整支舰队；击穿处是白热的熔洞，热沿板缝漫开，再炸成聚变火球。
- 近景把合成的金属共振与锣边、鼓皮的摩擦录音叠在一起。音量、声像和高频衰减跟随镜头和火线变化。
- 每一句字幕、每个数字、每个舰名都对过原著，见 [SOURCES.md](SOURCES.md)。分镜和做法见 [BRIEF.md](BRIEF.md)。

## 自己渲染

仓库里不放成片，也不放配乐素材，下载代码后自己生成。

**需要：**

- Node.js 22.19 或更新、FFmpeg
- Python 3.10 或更新
- 渲染时要联网（第一次会自动下载 headless Chrome；动画库 GSAP 从 CDN 加载）
- 中文字体用的是 macOS 自带的苹方。在 Windows、Linux 上也能渲染，但中文会换成系统里别的字体。

**步骤：**

```bash
git clone https://github.com/ethan-sun-dev/droplet.git
cd droplet
python3 -m venv .venv
source .venv/bin/activate

# 1. 安装声音合成依赖
pip install -r requirements.txt

# 2. 合成配乐与音效。首次运行自动下载约 85 MB 乐器单音采样。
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

V2 的乐谱在 `tools/score.py`。首次合成会从 [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) 下载固定版本的 CC0 乐器采样并存入 `tools/clips/`。已有旧版配乐片段时，可用 `DROPLET_SCORE=musicgen python tools/sound.py` 混入旧配乐。

正片共 3000 帧，默认每帧拍 8 次取平均。舰腹掠飞和火线跟拍分别用 16 次和 12 次采样。

## 目录

```
index.html          中文正片入口：画布和叠在上面的字幕、舰名牌、计数
compositions/       英文正片 en.html、中文片尾 end.html、英文片尾 end-en.html
film.js             全部 3D：舰队、水滴、镜头表、击穿和爆炸、成片处理
ship.js             程序生成战舰
lookdev.js          看模型用的临时机位（平时是 null）
tools/
  score.py          V2 原创配乐、实录采样缓存与片尾尾奏
  music.py          旧版 MusicGen 素材生成脚本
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
- [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) 乐器采样，CC0。录音 Sam Gossner 与 Simon Dalzell，采样剪辑 Elan Hickler。
- numpy、scipy、soundfile：合成和混音

## 许可

- **代码**：[MIT](LICENSE)
- **原创内容**（文档、分镜、为本片写的字幕、原创的画面设计）：[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **不在授权范围内**：
  - 原著的故事、设定、名称和片中引用的一句原文，权利归原著的权利人。本片是非官方同人改编，和作者、出版方及任何影视改编方都没有关系，也没有获得授权。
  - MusicGen 生成的配乐素材（不在仓库里）。模型权重按 CC BY-NC 4.0 授权，使用前自己看条款。
  - 第三方文件保留各自的许可（three.js 为 MIT）。

详见 [LICENSE](LICENSE)。
