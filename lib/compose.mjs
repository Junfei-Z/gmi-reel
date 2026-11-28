/**
 * Storyboard + measured voice clips → a HyperFrames project (index.html and
 * assets). Every scene becomes a timed clip; one paused GSAP timeline drives
 * all motion, so HyperFrames can seek any frame deterministically.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
export const WIDTH = 1920;
export const HEIGHT = 1080;
const LEAD = 0.35; // silence before a scene's voice starts
const TAIL = 0.7; // breath after it ends
const MIN_SCENE = { broll: 6, title: 4.5, command: 5.5, cards: 6, table: 6, terminal: 8, image: 5.5, stat: 4.5, cta: 5.5 };

const esc = value => String(value ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** Assign start/duration to every scene from its voice clip length. */
export function timeline(board, voiceDurations) {
  let cursor = 0;
  const scenes = board.scenes.map((scene, i) => {
    const voice = voiceDurations[i] ?? 0;
    const last = i === board.scenes.length - 1;
    const lead = i === 0 ? 0.6 : LEAD;
    const duration = Math.max(MIN_SCENE[scene.type] ?? 5, lead + voice + (last ? 2.2 : TAIL));
    const placed = { ...scene, index: i, start: round(cursor), duration: round(duration), voiceAt: round(cursor + lead), voice };
    cursor += duration;
    return placed;
  });
  return { scenes, total: round(cursor) };
}

const round = n => Math.round(n * 1000) / 1000;

/** Split narration into caption chunks timed across the voice clip. */
export function captions(scene) {
  // Split at sentence ends only: a "." inside "V4.1" or "K2.7" is not one.
  const sentences = scene.narration.split(/(?<=[.!?])\s+/u).map(s => s.trim()).filter(Boolean);
  const chunks = [];
  for (const sentence of sentences) {
    const words = sentence.split(/\s+/u);
    if (words.length <= 13) { chunks.push(sentence); continue; }
    // Break long sentences at a comma near the middle, else at the middle word.
    const mid = Math.floor(words.length / 2);
    let cut = mid;
    for (let d = 0; d < mid; d++) {
      if (words[mid - d]?.endsWith(",")) { cut = mid - d + 1; break; }
      if (words[mid + d]?.endsWith(",")) { cut = mid + d + 1; break; }
    }
    chunks.push(words.slice(0, cut).join(" "), words.slice(cut).join(" "));
  }
  const weight = chunks.map(c => c.length + 8);
  const sum = weight.reduce((a, b) => a + b, 0);
  let t = scene.voiceAt;
  const span = Math.max(scene.voice, 1);
  return chunks.map((text, i) => {
    const d = (span * weight[i]) / sum;
    const cap = { text, start: round(t), duration: round(Math.max(d, 0.6)) };
    t += d;
    return cap;
  });
}

/* ------------------------------------------------------------- templates */

function sceneTitle(s) {
  return `<div class="inner center">
    ${s.kicker ? `<div class="kicker">${esc(s.kicker)}</div>` : ""}
    <h1 class="display">${esc(s.heading)}</h1>
    ${s.sub ? `<p class="sub">${esc(s.sub)}</p>` : ""}
  </div>`;
}

function sceneBroll(s) {
  return `<div class="shade"></div><div class="inner center">
    ${s.kicker ? `<div class="kicker">${esc(s.kicker)}</div>` : ""}
    ${s.heading ? `<h1 class="display">${esc(s.heading)}</h1>` : ""}
    ${s.sub ? `<p class="sub">${esc(s.sub)}</p>` : ""}
  </div>`;
}

function typed(text) {
  return [...text].map(ch => `<span class="ch">${ch === " " ? "&nbsp;" : esc(ch)}</span>`).join("");
}

function sceneCommand(s) {
  const lines = s.commands.map(cmd => `<div class="tline"><span class="prompt">$</span> ${typed(cmd)}</div>`).join("");
  return `<div class="inner">
    ${s.heading ? `<h2>${esc(s.heading)}</h2>` : ""}
    <div class="term wide"><div class="bar"><i></i><i></i><i></i><span>terminal</span></div>
      <div class="tbody">${lines}<span class="cursor"></span></div></div>
    ${s.note ? `<p class="note">${esc(s.note)}</p>` : ""}
  </div>`;
}

function sceneCards(s) {
  const cols = s.items.length > 6 ? 4 : s.items.length > 4 ? 3 : 2;
  const cards = s.items.map(it => `<div class="card"><div class="ct">${esc(it.title)}</div>${it.meta ? `<div class="cm">${esc(it.meta)}</div>` : ""}</div>`).join("");
  return `<div class="inner"><h2>${esc(s.heading)}</h2><div class="cards cols-${cols}" style="grid-template-columns:repeat(${cols},1fr)">${cards}</div></div>`;
}

function sceneTable(s) {
  const head = s.columns.map(c => `<th>${esc(c)}</th>`).join("");
  const rows = s.rows.map(r => `<tr>${r.map((c, j) => `<td${j === 0 ? ' class="k"' : ""}>${esc(c)}</td>`).join("")}</tr>`).join("");
  return `<div class="inner"><h2>${esc(s.heading)}</h2><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function sceneTerminal(s) {
  const lines = s.lines.map(l => `<div class="tline k-${esc(l.kind ?? "out")}">${esc(l.text)}</div>`).join("");
  return `<div class="inner">
    ${s.heading ? `<h2>${esc(s.heading)}</h2>` : ""}
    <div class="term tall"><div class="bar"><i></i><i></i><i></i><span>${esc(s.title ?? "terminal")}</span></div><div class="tbody">${lines}</div></div>
  </div>`;
}

function sceneImage(s, assetName) {
  return `<div class="inner center">
    ${s.heading ? `<h2>${esc(s.heading)}</h2>` : ""}
    <div class="shot"><img src="assets/${esc(assetName)}" alt=""></div>
    ${s.caption ? `<p class="note">${esc(s.caption)}</p>` : ""}
  </div>`;
}

function sceneStat(s) {
  return `<div class="inner center"><div class="stat">${esc(s.value)}</div><div class="statl">${esc(s.label)}</div>${s.sub ? `<p class="note mono">${esc(s.sub)}</p>` : ""}</div>`;
}

function sceneCta(s) {
  const lines = (s.lines ?? []).map(l => `<div class="ctal">${esc(l)}</div>`).join("");
  return `<div class="inner center"><h1 class="display">${esc(s.heading)}</h1>${lines}${s.handle ? `<div class="handle">${esc(s.handle)}</div>` : ""}</div>`;
}

/* ------------------------------------------------------------- animation */

/** GSAP calls (as source text) for one scene, at absolute times. */
function animate(s) {
  const id = `#s${s.index}`;
  const t = s.start;
  const end = s.start + s.duration;
  const at = n => round(t + n);
  const out = [];
  const from = (sel, vars, time) => out.push(`tl.from(${JSON.stringify(`${id} ${sel}`)}, ${JSON.stringify(vars)}, ${time});`);
  const head = () => from("h2", { opacity: 0, y: 24, duration: 0.6, ease: "power3.out" }, at(0.15));

  switch (s.type) {
    case "broll":
      out.push(`tl.fromTo("#v${s.index}", {opacity:0, scale:1.0}, {opacity:1, duration:0.8, ease:"power2.out"}, ${at(0)});`);
      out.push(`tl.fromTo("#v${s.index}", {scale:1.0}, {scale:1.08, duration:${round(s.duration)}, ease:"none"}, ${at(0)});`);
      from(".kicker", { opacity: 0, y: 16, duration: 0.6, ease: "power3.out" }, at(0.6));
      from(".display", { opacity: 0, y: 40, filter: "blur(10px)", duration: 0.9, ease: "power3.out" }, at(0.8));
      from(".sub", { opacity: 0, y: 20, duration: 0.7, ease: "power3.out" }, at(1.4));
      out.push(`tl.to("#v${s.index}", {opacity:0, duration:0.4}, ${round(end - 0.4)});`);
      break;
    case "title":
      from(".kicker", { opacity: 0, y: 16, duration: 0.6, ease: "power3.out" }, at(0.2));
      from(".display", { opacity: 0, y: 40, filter: "blur(10px)", duration: 0.9, ease: "power3.out" }, at(0.35));
      from(".sub", { opacity: 0, y: 20, duration: 0.7, ease: "power3.out" }, at(0.95));
      break;
    case "command": {
      head();
      from(".term", { opacity: 0, y: 30, scale: 0.98, duration: 0.6, ease: "power3.out" }, at(0.3));
      const chars = s.commands.reduce((n, c) => n + c.length, 0);
      const each = Math.min(0.045, 1.8 / Math.max(chars, 1));
      out.push(`tl.fromTo(${JSON.stringify(`${id} .ch`)}, {opacity:0}, {opacity:1, duration:0.01, stagger:${round(each)}}, ${at(0.8)});`);
      const blinks = Math.max(1, Math.floor((s.duration - 1) / 0.5));
      out.push(`tl.fromTo(${JSON.stringify(`${id} .cursor`)}, {opacity:1}, {opacity:0, duration:0.25, repeat:${blinks}, yoyo:true, ease:"steps(1)"}, ${at(0.8)});`);
      from(".note", { opacity: 0, y: 16, duration: 0.6 }, at(Math.min(0.8 + chars * each + 0.3, s.duration - 1.5)));
      break;
    }
    case "cards":
      head();
      out.push(`tl.from(${JSON.stringify(`${id} .card`)}, {opacity:0, y:30, scale:0.96, duration:0.55, ease:"power3.out", stagger:0.12}, ${at(0.45)});`);
      break;
    case "table":
      head();
      from("thead", { opacity: 0, duration: 0.5 }, at(0.4));
      out.push(`tl.from(${JSON.stringify(`${id} tbody tr`)}, {opacity:0, x:-30, duration:0.55, ease:"power3.out", stagger:0.35}, ${at(0.6)});`);
      break;
    case "terminal": {
      head();
      from(".term", { opacity: 0, y: 30, duration: 0.6, ease: "power3.out" }, at(0.25));
      const n = s.lines.length;
      const first = 0.8;
      const lastAt = Math.max(first + 0.5, s.duration - 1.6);
      const gap = n > 1 ? (lastAt - first) / (n - 1) : 0;
      out.push(`tl.from(${JSON.stringify(`${id} .tline`)}, {opacity:0, y:8, duration:0.3, ease:"power2.out", stagger:${round(gap)}}, ${at(first)});`);
      break;
    }
    case "image":
      head();
      from(".shot", { opacity: 0, y: 40, scale: 0.96, duration: 0.8, ease: "power3.out" }, at(0.3));
      out.push(`tl.fromTo(${JSON.stringify(`${id} .shot img`)}, {scale:1}, {scale:1.07, duration:${round(s.duration)}, ease:"none"}, ${at(0)});`);
      from(".note", { opacity: 0, y: 16, duration: 0.6 }, at(1.0));
      break;
    case "stat":
      from(".stat", { opacity: 0, scale: 0.8, duration: 0.8, ease: "back.out(1.6)" }, at(0.3));
      from(".statl", { opacity: 0, y: 20, duration: 0.6 }, at(0.8));
      from(".note", { opacity: 0, y: 16, duration: 0.6 }, at(1.2));
      break;
    case "cta":
      from(".display", { opacity: 0, y: 30, filter: "blur(8px)", duration: 0.9, ease: "power3.out" }, at(0.3));
      out.push(`tl.from(${JSON.stringify(`${id} .ctal`)}, {opacity:0, y:16, duration:0.6, stagger:0.25}, ${at(0.9)});`);
      from(".handle", { opacity: 0, duration: 0.8 }, at(1.6));
      break;
    default:
      break;
  }
  // Every scene but the last eases out; the last holds to the end.
  if (s.type !== "cta") {
    out.push(`tl.to(${JSON.stringify(`${id} .inner`)}, {opacity:0, y:-18, duration:0.35, ease:"power2.in"}, ${round(end - 0.4)});`);
  }
  return out.join("\n      ");
}

/* --------------------------------------------------------------- project */

function fontFace(family, file, weight) {
  return `@font-face{font-family:"${family}";src:url("assets/${file}") format("woff2");font-weight:${weight};font-display:block}`;
}

/**
 * Write a HyperFrames project for the storyboard.
 * @param {object} board - normalized storyboard
 * @param {number[]} voiceDurations - seconds per scene
 * @param {string} outDir - project directory to (re)create
 * @param {string} baseDir - where relative image paths in the storyboard resolve
 */
export function writeProject(board, voiceDurations, outDir, baseDir) {
  const { scenes, total } = timeline(board, voiceDurations);
  fs.mkdirSync(path.join(outDir, "assets"), { recursive: true });

  // Local copies of everything the page loads: no network at render time.
  fs.copyFileSync(require.resolve("gsap/dist/gsap.min.js"), path.join(outDir, "assets", "gsap.min.js"));
  const fonts = [];
  for (const [pkg, family, prefix, weights] of [
    ["@fontsource/inter", "Inter", "inter-latin", [400, 500, 600, 700, 800]],
    ["@fontsource/jetbrains-mono", "JetBrains Mono", "jetbrains-mono-latin", [400, 500]],
  ]) {
    const dir = path.join(path.dirname(require.resolve(`${pkg}/package.json`)), "files");
    for (const w of weights) {
      const file = `${prefix}-${w}-normal.woff2`;
      fs.copyFileSync(path.join(dir, file), path.join(outDir, "assets", file));
      fonts.push(fontFace(family, file, w));
    }
  }

  const videos = [];
  const sections = scenes.map(s => {
    let body;
    if (s.type === "broll") {
      if (!s.src) throw new Error(`scene ${s.index} (broll) has no generated video yet; run the broll step first`);
      const src = path.isAbsolute(s.src) ? s.src : path.join(baseDir, s.src);
      const asset = `scene${s.index}.mp4`;
      // Generated clips are short (about 6s); slow one down rather than let
      // it run out before its scene ends. Slow dolly footage takes this well.
      const clip = Number.parseFloat(String(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src])));
      const target = path.join(outDir, "assets", asset);
      if (clip > 0 && clip < s.duration) {
        const factor = ((s.duration + 0.1) / clip).toFixed(4);
        execFileSync("ffmpeg", ["-y", "-v", "error", "-i", src, "-filter:v", `setpts=${factor}*PTS`, "-an", "-r", "30", "-c:v", "libx264", "-crf", "14", "-pix_fmt", "yuv420p", target]);
      } else {
        fs.copyFileSync(src, target);
      }
      videos.push(`<video id="v${s.index}" class="clip bvid" src="assets/${asset}" data-start="${s.start}" data-duration="${s.duration}" data-track-index="0" muted playsinline></video>`);
      body = sceneBroll(s);
    } else if (s.type === "image") {
      const src = path.isAbsolute(s.src) ? s.src : path.join(baseDir, s.src);
      const asset = `scene${s.index}${path.extname(src) || ".png"}`;
      fs.copyFileSync(src, path.join(outDir, "assets", asset));
      body = sceneImage(s, asset);
    } else {
      body = { title: sceneTitle, command: sceneCommand, cards: sceneCards, table: sceneTable, terminal: sceneTerminal, stat: sceneStat, cta: sceneCta }[s.type](s);
    }
    return `<section id="s${s.index}" class="clip scene t-${s.type}" data-start="${s.start}" data-duration="${s.duration}" data-track-index="1">${body}</section>`;
  }).join("\n      ");

  const caps = scenes.flatMap(captions);
  const capHtml = caps.map((c, i) => `<div id="c${i}" class="clip cap" data-start="${c.start}" data-duration="${c.duration}" data-track-index="3"><span>${esc(c.text)}</span></div>`).join("\n      ");
  const capAnim = caps.map((c, i) => `tl.from("#c${i} span", {opacity:0, y:10, duration:0.2}, ${c.start});`).join("\n      ");

  const accent = board.accent ?? "#2dd4bf";
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${WIDTH}, height=${HEIGHT}" />
    <title>${esc(board.project)}</title>
    <script src="assets/gsap.min.js"></script>
    <style>
      ${fonts.join("\n      ")}
      :root { --bg:#070b12; --ink:#e8edf5; --dim:#8a94a6; --line:#1d2533; --panel:#0e141f; --accent:${accent}; --violet:#8b5cf6; }
      * { margin:0; padding:0; box-sizing:border-box; }
      html, body { width:${WIDTH}px; height:${HEIGHT}px; overflow:hidden; background:var(--bg); }
      #root { position:relative; width:100%; height:100%; overflow:hidden; font-family:"Inter",sans-serif; color:var(--ink); }
      .bg { position:absolute; inset:0; overflow:hidden; }
      .blob { position:absolute; width:1100px; height:1100px; border-radius:50%; filter:blur(140px); opacity:.30; }
      .b1 { background:var(--accent); left:-300px; top:-420px; }
      .b2 { background:var(--violet); right:-380px; bottom:-520px; opacity:.24; }
      .grid { position:absolute; inset:0; background-image:linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px); background-size:64px 64px; opacity:.35; mask-image:radial-gradient(ellipse at center, #000 30%, transparent 75%); }
      .brand { position:absolute; left:72px; top:56px; font:500 24px "JetBrains Mono",monospace; color:var(--dim); display:flex; align-items:center; gap:14px; z-index:5; }
      .brand i { width:12px; height:12px; border-radius:50%; background:var(--accent); box-shadow:0 0 18px var(--accent); }
      .progress { position:absolute; left:0; bottom:0; height:6px; width:100%; background:linear-gradient(90deg,var(--accent),var(--violet)); transform-origin:left center; z-index:5; }
      .scene { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:120px 140px 190px; }
      .inner { width:100%; max-width:1640px; }
      .center { text-align:center; display:flex; flex-direction:column; align-items:center; }
      .bvid { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
      .shade { position:absolute; inset:0; background:radial-gradient(ellipse at center, rgba(7,11,18,.25) 0%, rgba(7,11,18,.78) 70%), linear-gradient(180deg, rgba(7,11,18,.2), rgba(7,11,18,.85)); }
      .t-broll .inner { position:relative; }
      .t-broll .display { text-shadow:0 8px 40px rgba(0,0,0,.6); }
      .kicker { font:600 30px "Inter"; letter-spacing:.18em; text-transform:uppercase; color:var(--accent); margin-bottom:28px; }
      .display { font:800 132px/1.02 "Inter"; letter-spacing:-.045em; }
      .t-title .display { background:linear-gradient(180deg,#fff 30%, #b9c6da); -webkit-background-clip:text; background-clip:text; color:transparent; }
      .sub { font:500 40px/1.35 "Inter"; color:var(--dim); margin-top:34px; max-width:1350px; }
      h2 { font:700 64px/1.1 "Inter"; letter-spacing:-.03em; margin-bottom:44px; }
      .t-image h2, .t-stat h2 { text-align:center; }
      .note { font:500 32px/1.4 "Inter"; color:var(--dim); margin-top:36px; }
      .mono { font-family:"JetBrains Mono",monospace; color:var(--accent); }
      .term { background:var(--panel); border:1px solid var(--line); border-radius:22px; box-shadow:0 30px 80px rgba(0,0,0,.45); overflow:hidden; }
      .bar { display:flex; gap:10px; align-items:center; padding:18px 24px; background:#131a27; border-bottom:1px solid var(--line); font:500 22px "JetBrains Mono"; color:var(--dim); }
      .bar i { width:14px; height:14px; border-radius:50%; background:#ff5f57; } .bar i:nth-child(2){background:#febc2e} .bar i:nth-child(3){background:#28c840}
      .bar span { margin-left:14px; }
      .tbody { padding:34px 40px; font:500 38px/1.55 "JetBrains Mono",monospace; }
      .tall .tbody { font-size:29px; line-height:1.6; padding:28px 36px; }
      .prompt { color:var(--accent); }
      .cursor { display:inline-block; width:20px; height:40px; background:var(--accent); vertical-align:middle; margin-left:6px; }
      .k-cmd { color:#fff; } .k-tool { color:#7dd3fc; } .k-out { color:var(--dim); } .k-ok { color:#5fd38d; font-weight:500; } .k-dim { color:#5b6577; }
      .cards { display:grid; gap:26px; }
      .card { background:linear-gradient(180deg,#121a28,#0d131e); border:1px solid var(--line); border-radius:20px; padding:30px 30px 28px; }
      .ct { font:700 34px/1.2 "Inter"; letter-spacing:-.01em; }
      .cm { font:500 24px "JetBrains Mono"; color:var(--accent); margin-top:14px; }
      .cols-4 .card { padding:28px 26px 26px; } .cols-4 .ct { font-size:30px; white-space:nowrap; } .cols-4 .cm { font-size:19px; white-space:nowrap; }
      table { width:100%; border-collapse:separate; border-spacing:0; font-size:30px; background:var(--panel); border:1px solid var(--line); border-radius:20px; overflow:hidden; }
      th { text-align:left; font:600 24px "Inter"; letter-spacing:.08em; text-transform:uppercase; color:var(--dim); padding:22px 28px; background:#131a27; }
      td { padding:24px 28px; border-top:1px solid var(--line); font:500 28px/1.35 "JetBrains Mono"; color:#cfd7e3; }
      td.k { color:var(--accent); font-weight:500; }
      .shot { border-radius:22px; overflow:hidden; border:1px solid var(--line); box-shadow:0 30px 90px rgba(0,0,0,.5); max-width:1500px; max-height:640px; }
      .shot img { display:block; max-width:1500px; max-height:640px; width:auto; height:auto; }
      .stat { font:800 260px/1 "Inter"; letter-spacing:-.05em; background:linear-gradient(90deg,var(--accent),var(--violet)); -webkit-background-clip:text; background-clip:text; color:transparent; }
      .statl { font:600 48px "Inter"; margin-top:18px; }
      .ctal { font:500 38px "JetBrains Mono"; color:#cfd7e3; margin-top:26px; }
      .ctal:first-of-type { margin-top:44px; }
      .handle { font:600 34px "Inter"; color:var(--accent); margin-top:52px; }
      .cap { position:absolute; left:0; right:0; bottom:74px; display:flex; justify-content:center; z-index:6; }
      .cap span { max-width:1500px; text-align:center; font:600 38px/1.35 "Inter"; color:#fff; background:rgba(6,9,15,.72); border:1px solid rgba(255,255,255,.08); padding:14px 30px; border-radius:16px; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${WIDTH}" data-height="${HEIGHT}">
      <div class="bg"><div class="blob b1"></div><div class="blob b2"></div><div class="grid"></div></div>
      <div class="brand"><i></i>${esc(board.project)}</div>
      <div class="progress"></div>
      ${videos.join("\n      ")}
      ${sections}
      ${capHtml}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      tl.fromTo(".b1", { x: 0, y: 0 }, { x: 260, y: 160, duration: ${total}, ease: "none" }, 0);
      tl.fromTo(".b2", { x: 0, y: 0 }, { x: -220, y: -140, duration: ${total}, ease: "none" }, 0);
      tl.fromTo(".progress", { scaleX: 0 }, { scaleX: 1, duration: ${total}, ease: "none" }, 0);
      ${scenes.map(animate).join("\n      ")}
      ${capAnim}
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;
  fs.writeFileSync(path.join(outDir, "index.html"), html);
  fs.writeFileSync(path.join(outDir, "timing.json"), JSON.stringify({ total, scenes: scenes.map(({ index, type, start, duration, voiceAt, voice }) => ({ index, type, start, duration, voiceAt, voice })) }, null, 2) + "\n");
  return { scenes, total };
}
