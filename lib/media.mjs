/**
 * Media generation on GMI Cloud: voiceover (text-to-speech), background
 * music, and b-roll footage (text-to-video). Results are cached by a hash of
 * their inputs, so re-running after a storyboard edit only pays for what
 * changed.
 */
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { download, mediaUrl, runJob } from "./gmi.mjs";
import { mapLimit } from "./util.mjs";

export const MODELS = Object.freeze({
  speech: "minimax-tts-speech-2.8-hd",
  music: "minimax-music-3.0",
  video: "MiniMax-H3",
});

const hash = value => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

/** Seconds of audio/video in a media file. */
export function duration(file) {
  const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number.parseFloat(String(out).trim());
}

/** Refuse a download that is not the media we asked for (e.g. a thumbnail). */
function expectMedia(file, kind) {
  const format = String(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=format_name", "-of", "csv=p=0", file])).trim();
  const seconds = duration(file);
  if (!(seconds > 0) || /image|jpeg|png|webp/u.test(format)) {
    throw new Error(`expected ${kind} from GMI but got ${format || "an unreadable file"} (${file})`);
  }
}

async function cached(dir, inputs, ext, make) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${hash(inputs)}${ext}`);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return { file, cached: true };
  const tmp = `${file}.part`;
  await make(tmp);
  fs.renameSync(tmp, file);
  return { file, cached: false };
}

/** One TTS clip per scene; returns [{ file, seconds }]. */
export async function voiceover(board, workDir, { log = () => {}, concurrency = 3 } = {}) {
  return mapLimit(board.scenes, concurrency, async (scene, i) => {
    const text = scene.speech ?? scene.narration;
    const payload = { text, voice_id: board.voice };
    const { file, cached: hit } = await cached(path.join(workDir, "voice"), { model: MODELS.speech, payload }, ".mp3", async tmp => {
      const job = await runJob(MODELS.speech, payload, { log });
      await download(mediaUrl(job.outcome, "audio"), tmp);
      expectMedia(tmp, "audio");
    });
    const seconds = duration(file);
    log(`voice ${i + 1}/${board.scenes.length}: ${seconds.toFixed(2)}s${hit ? " (cached)" : ""}`);
    return { file, seconds };
  });
}

/** Instrumental background music from the storyboard's music prompt. */
export async function music(board, workDir, { log = () => {} } = {}) {
  // The music model requires lyrics; structure tags with no words keep it instrumental.
  const payload = { prompt: board.music, lyrics: "[Intro]\n[Instrumental]\n[Inst]\n[Outro]", is_instrumental: true };
  const { file, cached: hit } = await cached(path.join(workDir, "music"), { model: MODELS.music, payload }, ".mp3", async tmp => {
    const job = await runJob(MODELS.music, payload, { log, timeoutMs: 1_200_000 });
    await download(mediaUrl(job.outcome, "audio"), tmp);
    expectMedia(tmp, "audio");
  });
  log(`music: ${duration(file).toFixed(1)}s${hit ? " (cached)" : ""}`);
  return file;
}

/** Generate footage for every broll scene that has no `src` yet. */
export async function broll(board, workDir, { log = () => {} } = {}) {
  const scenes = board.scenes.filter(s => s.type === "broll" && !s.src);
  await mapLimit(scenes, 2, async scene => {
    const payload = { prompt: scene.prompt, duration: 6, resolution: "768P" };
    const { file, cached: hit } = await cached(path.join(workDir, "broll"), { model: MODELS.video, payload }, ".mp4", async tmp => {
      const job = await runJob(MODELS.video, payload, { log, intervalMs: 10_000, timeoutMs: 1_800_000 });
      await download(mediaUrl(job.outcome, "video"), tmp);
      expectMedia(tmp, "video");
    });
    scene.src = file;
    log(`broll: ${path.basename(file)}${hit ? " (cached)" : ""}`);
  });
  return board;
}
