# droplet

**中文** | [English](AGENTS.en.md)

《水滴：末日战役》：一支 100 秒的 3D 短片，HyperFrames + Three.js，画面和音效全部由代码生成。根据刘慈欣《三体Ⅱ：黑暗森林》的情节改编，非官方同人作品。代码 MIT，原创内容 CC BY 4.0，原著的权利不在授权范围内（见 `LICENSE`）。

这份说明对任何模型、任何 AI 编程工具都适用。动手前先读 `BRIEF.md`；改字幕、数字、舰名前先读 `SOURCES.md`。

## 目录

```
index.html, compositions/   四个入口：中文正片、英文正片 en.html、中文片尾 end.html、英文片尾 end-en.html
film.js, ship.js            3D 场景和程序生成的战舰
lookdev.js                  看模型用的临时机位，提交和渲染前必须是 null
tools/                      music.py（配乐素材）、sound.py（音效和混音）、end_sound.py（片尾声音）、stage.sh
assets/vendor/three/        three.js r170
work/                       本地工作区，不进 git：成片、样帧、试片、内部记录
```

## 约定

- **生成物不进仓库**：`tools/clips/`（MusicGen 素材）、`assets/*.wav`、`out/`、样帧、截图都不提交。成片和过程文件放 `work/`。
- **不放公司标识、内部路径、个人隐私信息、平台账号信息**（公开的 GitHub 用户名和 noreply 提交邮箱除外）。片尾落款只用“老孙 | Ethan Sun”（英文 Ethan Sun）。
- **尊重原著**：字幕用自己的话，不抄原文；只保留片尾那一句署名的引文。画面自己设计，不照搬动画版、剧版、同人作品或任何电影的飞船造型。改事实前查 `SOURCES.md`，新说法先找出处写进去。
- **公开文档中英双语**：中文 `X.md`，英文同目录 `X.en.md`，开头互相链接，改一份同步改另一份。适用于 README、AGENTS、BRIEF、SOURCES；代码注释用中文。
- 项目说明写 `AGENTS.md`，不建 `CLAUDE.md`。

## 改之前要知道的

- **每一帧只由时间决定**：不用 `Date.now()`、不带种子的随机数、定时器、无限循环的动画。
- **一个工程只认一个根合成**：中文正片是 `index.html`，其余三个入口在 `compositions/`，用 `render -c compositions/x.html` 渲染。`check` 和 `snapshot` 只看 `index.html`，查别的入口用 `bash tools/stage.sh compositions/x.html <临时目录>`，再进临时目录跑。
- **舰队算法有两份**：`film.js` 开头和 `tools/sound.py` 的 `fleet()` 用同一个随机数发生器、同样的调用次序。改了舰队排法、逃跑方向或击穿次序，两边一起改，并各打印几艘战舰的位置和被击穿时刻对一遍。
- **时间点在好几处**：字幕、切点在 `index.html` 和 `compositions/en.html`；击穿、爆炸的时间在 `film.js`；`sound.py` 跟着它们。改时间线要几处一起看。
- **渲染慢**：`film.js` 的 `SS`（每帧拍几次，默认 8）直接乘渲染时间。调试时可以临时调低，提交前改回。
- **AAC 真峰值保护**：渲染器在 AAC 编码后会再限一道幅，成片响的段落可能比 `assets/sound.wav` 低零点几 dB。交付前量 mp4 里的音轨。
- **配乐素材不可复现**：MusicGen 换机器生成的结果完全不同，`sound.py` 里量好的调和对点只对原片段成立。

## 检查和交付

```bash
npm run check                                   # 中文正片
bash tools/stage.sh compositions/en.html /tmp/x && (cd /tmp/x && npx --yes hyperframes@0.10.18 check)
npx --yes hyperframes@0.10.18 snapshot --at 5,45,53.5,90
```

- `check` 无错误再渲染；改过的地方截帧检查。能看图的模型自己看，不能看的把截帧交给人看，不要说“看过了”。
- 声音同理：能听音频的模型才能说“听过”，否则如实说“只按数字核对过”。

## 环境

- Node.js ≥22.19、FFmpeg；HyperFrames 用 `npx --yes hyperframes@0.10.18`。
- Python 3：`pip install -r requirements.txt`（numpy、scipy、soundfile）；重新生成配乐素材再装 `requirements-music.txt`（torch、transformers）。

## 提交

- GitHub 账号 ethan-sun-dev；提交身份 `Ethan Sun <297407535+ethan-sun-dev@users.noreply.github.com>`。
