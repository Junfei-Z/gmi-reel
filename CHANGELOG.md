# Changelog

## v0.1.1 — 2026-11-28

- Fix: `broll` scenes downloaded the thumbnail instead of the video. MiniMax-H3 jobs return both
  `thumbnail_image_url` and `video_url`, and 0.1.0 took the first media URL it found. Media URLs are
  now picked by kind (audio, video), and every download is checked with ffprobe, so a wrong file
  fails loudly instead of breaking the render.
- Captions no longer split at the dot inside a version number ("V4.1").
- Music shorter than the video is slowed slightly to fit (pitch kept), and is looped only if it is
  far too short.

## v0.1.0 — 2026-11-28

First release: `gmi-reel plan` (README → storyboard with a GMI-hosted chat model) and
`gmi-reel make` (b-roll, voiceover, music on GMI Cloud → HyperFrames render → mix → MP4).
