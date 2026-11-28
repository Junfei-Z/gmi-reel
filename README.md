# gmi-reel

[![npm](https://img.shields.io/npm/v/gmi-reel)](https://www.npmjs.com/package/gmi-reel)
[![ci](https://github.com/Junfei-Z/gmi-reel/actions/workflows/ci.yml/badge.svg)](https://github.com/Junfei-Z/gmi-reel/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/Junfei-Z/gmi-reel)](LICENSE)

**English** | [简体中文](README.zh-CN.md)

**Turn a README into a narrated launch video, using models on [GMI Cloud](https://www.gmicloud.ai) and frame-by-frame rendering with [HyperFrames](https://github.com/heygen-com/hyperframes).**

```
README.md ──► storyboard.json ──► voiceover + music + b-roll ──► HyperFrames render ──► reel.mp4
            chat model (GMI)      TTS · music · text-to-video      (headless Chrome,      H.264/AAC,
            you review/edit       (GMI request queue)               every frame seeked)    captions burned in
```

| Step | GMI Cloud model | What it produces |
|---|---|---|
| Plan | `deepseek-ai/DeepSeek-V4.1-Flash` (chat) | `storyboard.json`: scenes, on-screen text, narration |
| Voice | `minimax-tts-speech-2.8-hd` | one narration clip per scene |
| Music | `minimax-music-3.0` | an instrumental background track |
| B-roll | `MiniMax-H3` (text-to-video) | footage for `broll` scenes |

<p align="center">
  <a href="examples/gmi-reel/gmi-reel.mp4"><img src="examples/gmi-reel/preview.gif" width="720" alt="Preview of the gmi-reel launch video, made with gmi-reel"></a>
</p>
<p align="center"><i>▶ <a href="examples/gmi-reel/gmi-reel.mp4">Watch the 60-second video</a> (1080p, English voiceover, captions). gmi-reel made it from this README: the draft is <a href="examples/gmi-reel/storyboard.draft.json">storyboard.draft.json</a> and the reviewed version is <a href="examples/gmi-reel/storyboard.json">storyboard.json</a>.</i></p>

### Example: a plugin launch video

The same pipeline made the launch video for [dsh-provider-gmi](https://github.com/Junfei-Z/dsh-provider-gmi), a DeepSeek Harness plugin. That video is 75 seconds long and has seven scenes, including a replay of a real agent run:

<p align="center">
  <a href="examples/dsh-provider-gmi/dsh-provider-gmi.mp4"><img src="examples/dsh-provider-gmi/poster.png" width="600" alt="Frame from the dsh-provider-gmi launch video made with gmi-reel"></a>
</p>
<p align="center"><i>Click for the MP4. Its storyboard is <a href="examples/dsh-provider-gmi/storyboard.json">examples/dsh-provider-gmi/storyboard.json</a>.</i></p>

## Quick start

Needs Node ≥ 22, `ffmpeg`, and a GMI Cloud API key. HyperFrames finds a local Chrome, or downloads one.

```sh
export GMI_API_KEY=...                     # from the GMI Cloud console
npx gmi-reel plan README.md                # → storyboard.json, drafted by a GMI-hosted model
# read storyboard.json and fix anything that is not quite right
npx gmi-reel make storyboard.json -o launch.mp4
```

`make` prints each stage as it goes: b-roll, voiceover, music, render, mix. Generated media is cached under `.reel/` next to the storyboard, keyed by its inputs. After an edit, only the scenes whose text changed are voiced again.

## The storyboard

One JSON file decides the whole video. A model drafts it, and you edit it as text.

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

| Scene `type` | Fields | On screen |
|---|---|---|
| `broll` | `prompt`, opt. `kicker` `heading` `sub` | generated footage with a title on top |
| `title` | `heading`, opt. `kicker` `sub` | large title |
| `command` | `commands[]`, opt. `heading` `note` | terminal with the commands typed out |
| `cards` | `heading`, `items[{title, meta}]` | up to 8 cards |
| `table` | `heading`, `columns[]`, `rows[][]` | a table, row by row |
| `terminal` | `lines[{text, kind}]`, opt. `heading` `title` | a log replayed line by line (`kind`: cmd, tool, out, ok, dim) |
| `image` | `src`, opt. `heading` `caption` | a screenshot with a slow zoom |
| `stat` | `value`, `label`, opt. `sub` | one big number |
| `cta` | `heading`, opt. `lines[]` `handle` | closing card |

Every scene has a `narration`, which is spoken and also shown as captions. A scene can also set `speech` to change only what the voice reads, e.g. `"V4.1"` → `"V four point one"`. Each scene lasts as long as its narration plus a short pause, with a minimum per scene type.

The planning prompt tells the model to use only facts from the README. It also bans superlatives, prices, competitor comparisons and roadmap promises, because a launch video is a public claim. You should still read the draft before you make the video.

## How the video is made

- **Composition.** `lib/compose.mjs` writes one HyperFrames `index.html`. Each scene is a timed clip, captions are timed clips, and a single paused GSAP timeline drives every animation. Fonts, GSAP and images are copied in, so the render makes no network calls and uses no `Math.random()` or clock time. Every frame is the same on every run.
- **Render.** `hyperframes render` seeks each frame in headless Chrome and pipes it to FFmpeg.
- **Audio.** `lib/mix.mjs` places each voice clip at its scene offset and fades the music in and out. It ducks the music under the voice with a sidechain compressor, normalises the mix to −16 LUFS, and muxes it as H.264 + AAC with `faststart`. That file posts to X as is. Music shorter than the video is slowed slightly to fit, keeping its pitch, and is looped only when it is far too short.
- **B-roll.** Generated clips are about 6 seconds long. If a scene runs longer, the clip is slowed to fit, not looped.

## Development

```sh
npm test      # 9 offline tests: storyboard rules, timing, captions, composition, GMI clients against a mock server
```

## License

MIT. HyperFrames is Apache-2.0. Inter and JetBrains Mono fonts ship under the SIL Open Font License, via @fontsource. Generated media belongs to you, under GMI Cloud's terms and the terms of each model's provider. This is a community project and is not affiliated with GMI Cloud.
