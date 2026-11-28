/**
 * Audio mix and final mux with ffmpeg: voice clips placed at their scene
 * offsets, music trimmed to length, faded, and ducked under the voice, then
 * loudness-normalised and muxed onto the silent HyperFrames render as an
 * H.264/AAC MP4 that X, YouTube and LinkedIn accept as-is.
 */
import { execFileSync } from "node:child_process";

/**
 * @param {{ total:number, scenes:{voiceAt:number}[] }} timing
 * @param {{file:string}[]} voices - one per scene, same order
 * @param {string|null} musicFile
 * @param {string} out - .m4a path
 */
export function mixAudio(timing, voices, musicFile, out, { musicVolume = 0.5 } = {}) {
  const args = ["-y", "-v", "error"];
  voices.forEach(v => args.push("-i", v.file));
  // Generated tracks often run shorter than the video. Slow a near miss down
  // (pitch is kept, and soft music hides a few BPM); loop anything shorter.
  let stretch = "";
  if (musicFile) {
    const length = Number.parseFloat(String(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", musicFile])));
    const factor = length / (timing.total + 0.5);
    if (factor < 1 && factor >= 0.8) stretch = `atempo=${factor.toFixed(4)},`;
    else if (factor < 0.8) args.push("-stream_loop", "-1");
    args.push("-i", musicFile);
  }

  const parts = voices.map((_, i) => {
    const ms = Math.round(timing.scenes[i].voiceAt * 1000);
    return `[${i}:a]aresample=44100,aformat=channel_layouts=stereo,adelay=${ms}|${ms}[v${i}]`;
  });
  const voiceBus = `${voices.map((_, i) => `[v${i}]`).join("")}amix=inputs=${voices.length}:normalize=0:dropout_transition=0,apad=whole_dur=${timing.total}[voice]`;
  let graph = [...parts, voiceBus];
  let tail;
  if (musicFile) {
    const m = voices.length;
    const fadeOut = Math.max(0, timing.total - 3);
    graph.push(
      `[${m}:a]aresample=44100,aformat=channel_layouts=stereo,${stretch}atrim=0:${timing.total},asetpts=PTS-STARTPTS,afade=t=in:d=1.5,afade=t=out:st=${fadeOut}:d=3,volume=${musicVolume}[music]`,
      "[voice]asplit=2[vmix][vkey]",
      "[music][vkey]sidechaincompress=threshold=0.03:ratio=4:attack=30:release=500[ducked]",
      "[vmix][ducked]amix=inputs=2:normalize=0:duration=first[mixed]",
    );
    tail = "[mixed]";
  } else {
    tail = "[voice]";
  }
  graph.push(`${tail}loudnorm=I=-16:TP=-1.5:LRA=11,atrim=0:${timing.total}[out]`);
  args.push("-filter_complex", graph.join(";"), "-map", "[out]", "-c:a", "aac", "-b:a", "192k", "-ar", "44100", out);
  execFileSync("ffmpeg", args, { stdio: ["ignore", "inherit", "inherit"] });
  return out;
}

/** Mux the silent render with the mix into a web-ready MP4. */
export function mux(videoFile, audioFile, out) {
  execFileSync("ffmpeg", [
    "-y", "-v", "error", "-i", videoFile, "-i", audioFile,
    "-map", "0:v:0", "-map", "1:a:0",
    "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-profile:v", "high",
    "-c:a", "copy", "-shortest", "-movflags", "+faststart", out,
  ], { stdio: ["ignore", "inherit", "inherit"] });
  return out;
}
