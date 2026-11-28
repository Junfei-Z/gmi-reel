# gmi-reel

[![npm](https://img.shields.io/npm/v/gmi-reel)](https://www.npmjs.com/package/gmi-reel)
[![ci](https://github.com/Junfei-Z/gmi-reel/actions/workflows/ci.yml/badge.svg)](https://github.com/Junfei-Z/gmi-reel/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/Junfei-Z/gmi-reel)](LICENSE)

[English](README.md) | **简体中文**

**把一份 README 变成带配音的发布视频：脚本、配音、配乐和空镜都用 [GMI Cloud](https://www.gmicloud.ai) 上的模型生成，再由 [HyperFrames](https://github.com/heygen-com/hyperframes) 逐帧渲染。**

```
README.md ──► storyboard.json ──► 配音 + 配乐 + 空镜 ──────────► HyperFrames 渲染 ──► reel.mp4
            对话模型起草（GMI）    TTS · 音乐 · 文生视频           （无头 Chrome，       H.264/AAC，
            你审阅、修改           （GMI 任务队列）                 逐帧定位截取）        字幕烧录在画面里
```

| 步骤 | GMI Cloud 模型 | 产出 |
|---|---|---|
| 分镜 | `deepseek-ai/DeepSeek-V4.1-Flash`（对话） | `storyboard.json`：场景、画面文字、旁白 |
| 配音 | `minimax-tts-speech-2.8-hd` | 每个场景一段旁白 |
| 配乐 | `minimax-music-3.0` | 一段纯音乐背景 |
| 空镜 | `MiniMax-H3`（文生视频） | `broll` 场景用的画面 |

<p align="center">
  <a href="examples/gmi-reel/gmi-reel.mp4"><img src="examples/gmi-reel/preview.gif" width="720" alt="gmi-reel 介绍视频预览（由 gmi-reel 自己制作）"></a>
</p>
<p align="center"><i>▶ <a href="examples/gmi-reel/gmi-reel.mp4">观看 60 秒介绍视频</a>（1080p、英文配音、字幕）。这条视频是 gmi-reel 根据本仓库的 README 自己做的：模型起草的分镜是 <a href="examples/gmi-reel/storyboard.draft.json">storyboard.draft.json</a>，人工审改后的版本是 <a href="examples/gmi-reel/storyboard.json">storyboard.json</a>。</i></p>

### 示例：一个插件的发布视频

同一套流程也做了 DeepSeek Harness 插件 [dsh-provider-gmi](https://github.com/Junfei-Z/dsh-provider-gmi) 的发布视频。那条视频 75 秒、七个场景，其中包括一次真实智能体运行的回放：

<p align="center">
  <a href="examples/dsh-provider-gmi/dsh-provider-gmi.mp4"><img src="examples/dsh-provider-gmi/poster.png" width="600" alt="dsh-provider-gmi 发布视频的一帧，由 gmi-reel 制作"></a>
</p>
<p align="center"><i>点击观看 MP4。它的分镜在 <a href="examples/dsh-provider-gmi/storyboard.json">examples/dsh-provider-gmi/storyboard.json</a>。</i></p>

## 快速开始

需要 Node ≥ 22、`ffmpeg` 和一个 GMI Cloud API Key。HyperFrames 会找本机已有的 Chrome，找不到就自动下载一个。

```sh
export GMI_API_KEY=...                     # 在 GMI Cloud 控制台创建
npx gmi-reel plan README.md                # → storyboard.json，由 GMI 上的模型起草
# 读一遍 storyboard.json，把不准确的地方改掉
npx gmi-reel make storyboard.json -o launch.mp4
```

`make` 会依次打印每个阶段：空镜、配音、配乐、渲染、混音。生成的素材按输入内容缓存在分镜旁边的 `.reel/` 目录里。改了分镜之后，只有文字变了的场景会重新配音。

## 分镜（storyboard）

整条视频由一个 JSON 文件决定。模型负责起草，你像改普通文本一样修改它。

```json
{
  "project": "my-tool",
  "accent": "#2dd4bf",
  "voice": "English_expressive_narrator",
  "music": "Soft, warm instrumental background music ... no vocals",
  "scenes": [
    { "type": "broll", "prompt": "slow dolly through a dark server hall ...", "heading": "my-tool",
      "narration": "Meet my-tool." },
    { "type": "command", "heading": "Install", "commands": ["npm i my-tool"],
      "narration": "Install it with one command." }
  ]
}
```

| 场景 `type` | 字段 | 画面 |
|---|---|---|
| `broll` | `prompt`，可选 `kicker` `heading` `sub` | 生成的空镜，上面叠标题 |
| `title` | `heading`，可选 `kicker` `sub` | 大标题 |
| `command` | `commands[]`，可选 `heading` `note` | 终端里逐字打出命令 |
| `cards` | `heading`、`items[{title, meta}]` | 最多 8 张卡片 |
| `table` | `heading`、`columns[]`、`rows[][]` | 表格，逐行出现 |
| `terminal` | `lines[{text, kind}]`，可选 `heading` `title` | 日志逐行回放（`kind`：cmd、tool、out、ok、dim） |
| `image` | `src`，可选 `heading` `caption` | 截图，带缓慢推近 |
| `stat` | `value`、`label`，可选 `sub` | 一个大数字 |
| `cta` | `heading`，可选 `lines[]` `handle` | 结尾卡片 |

每个场景都有 `narration`：既会被读出来，也会作为字幕显示。场景还可以设置 `speech`，只改变配音读的内容，例如把 `"V4.1"` 读成 `"V four point one"`。每个场景的时长等于旁白长度加一小段停顿，并且每种场景有最短时长。

起草分镜的提示词要求模型只使用 README 里写到的事实，并禁止最高级形容词、价格、竞品对比和路线图承诺，因为发布视频是一种公开声明。即便如此，生成视频前你仍然应该亲自读一遍草稿。

## 视频是怎么做出来的

- **合成**：`lib/compose.mjs` 生成一个 HyperFrames 的 `index.html`。每个场景是一个定时片段，字幕也是定时片段，所有动画由一条暂停状态的 GSAP 时间线驱动。字体、GSAP 和图片都会复制到项目里，所以渲染时不发任何网络请求，也不使用 `Math.random()` 或当前时间。同一份分镜每次渲染出的每一帧都完全相同。
- **渲染**：`hyperframes render` 在无头 Chrome 里逐帧定位、截取，再把帧交给 FFmpeg 编码。
- **音频**：`lib/mix.mjs` 把每段配音放到对应场景的时间点，给配乐加淡入淡出，并用侧链压缩在有人声时自动压低音乐。混音响度统一到 −16 LUFS，最后封装成带 `faststart` 的 H.264 + AAC 文件，可以直接发到 X。配乐比视频短时，会在保持音调的前提下略微放慢来铺满全片；短得太多时才会循环。
- **空镜**：生成的空镜大约 6 秒。场景更长时，会把空镜放慢到正好铺满，而不是循环播放。

## 开发

```sh
npm test      # 9 个离线测试：分镜规则、时间轴、字幕、合成结果，以及用模拟服务器测试 GMI 客户端
```

## 许可

MIT。HyperFrames 采用 Apache-2.0。Inter 和 JetBrains Mono 字体通过 @fontsource 引入，采用 SIL Open Font License。生成的媒体归你所有，但须遵守 GMI Cloud 及各模型提供方的条款。本项目是社区项目，与 GMI Cloud 无隶属关系。
