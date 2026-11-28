#!/usr/bin/env node
// gmi-reel — turn a README into a narrated launch video with GMI Cloud
// (storyboard by a chat model, voiceover by TTS, music, b-roll by text-to-video)
// rendered frame by frame with HyperFrames.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { writeProject } from "../lib/compose.mjs";
import { broll, music, voiceover } from "../lib/media.mjs";
import { mixAudio, mux } from "../lib/mix.mjs";
import { plan } from "../lib/plan.mjs";
import { normalize, validate } from "../lib/storyboard.mjs";

const require = createRequire(import.meta.url);

const HELP = `Usage:
  gmi-reel plan <README.md> [-o storyboard.json] [--notes "..."]
      Draft a storyboard with a GMI-hosted chat model. Review and edit it before making the video.
  gmi-reel make <storyboard.json> [-o reel.mp4] [--no-music] [--work <dir>] [--fps 30] [--workers auto|N]
      Generate b-roll, voiceover and music on GMI, render with HyperFrames, mix and mux.

Needs GMI_API_KEY, ffmpeg and Chrome (HyperFrames finds or downloads it).`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", short: "o" },
    notes: { type: "string", default: "" },
    work: { type: "string" },
    fps: { type: "string", default: "30" },
    workers: { type: "string", default: "auto" },
    "no-music": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

const [command, input] = positionals;
const log = msg => console.error(`[gmi-reel] ${msg}`);

if (values.help || !command || !input) {
  console.log(HELP);
  process.exit(values.help ? 0 : 2);
}

try {
  if (command === "plan") {
    const out = values.out ?? path.join(path.dirname(input), "storyboard.json");
    const { board, problems } = await plan(fs.readFileSync(input, "utf8"), { notes: values.notes, log });
    fs.writeFileSync(out, JSON.stringify(board, null, 2) + "\n");
    log(`wrote ${out} (${board.scenes.length} scenes)`);
    if (problems.length) log(`still needs fixing by hand:\n  - ${problems.join("\n  - ")}`);
    log("Read it, fix anything inaccurate, then: gmi-reel make " + out);
  } else if (command === "make") {
    const boardFile = path.resolve(input);
    const baseDir = path.dirname(boardFile);
    const board = normalize(JSON.parse(fs.readFileSync(boardFile, "utf8")));
    const problems = validate(board);
    if (problems.length) throw new Error(`storyboard has problems:\n  - ${problems.join("\n  - ")}`);
    const work = path.resolve(values.work ?? path.join(baseDir, ".reel"));
    const out = path.resolve(values.out ?? path.join(baseDir, `${board.project}.mp4`));

    log("1/5 b-roll (text-to-video)");
    await broll(board, work, { log });
    log("2/5 voiceover (text-to-speech)");
    const voices = await voiceover(board, work, { log });
    log("3/5 music");
    const musicFile = values["no-music"] ? null : await music(board, work, { log });

    log("4/5 composition + HyperFrames render");
    const project = path.join(work, "project");
    fs.rmSync(project, { recursive: true, force: true });
    const timing = writeProject(board, voices.map(v => v.seconds), project, baseDir);
    const hf = path.join(path.dirname(require.resolve("hyperframes/package.json")), "bin", "hyperframes.mjs");
    const silent = path.join(work, "silent.mp4");
    execFileSync(process.execPath, [hf, "lint", project], { stdio: "inherit" });
    execFileSync(process.execPath, [hf, "render", project, "-o", silent, "--fps", values.fps, "--workers", values.workers], { stdio: "inherit" });

    log("5/5 mix + mux");
    const mix = path.join(work, "mix.m4a");
    mixAudio(timing, voices, musicFile, mix);
    mux(silent, mix, out);
    log(`done: ${out} (${timing.total.toFixed(1)}s, ${board.scenes.length} scenes)`);
  } else {
    console.error(`Unknown command "${command}".\n\n${HELP}`);
    process.exit(2);
  }
} catch (error) {
  console.error(`[gmi-reel] ${error.message}`);
  process.exit(1);
}
