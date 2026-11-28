// Offline tests: storyboard rules, timing, captions, the generated HyperFrames
// project, and the GMI clients against a local mock server. No key, no network.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

process.env.GMI_API_KEY = "test-key";

const sample = () => ({
  project: "demo-tool",
  scenes: [
    { type: "title", heading: "demo-tool", narration: "Meet demo tool. It does one thing well." },
    { type: "command", commands: ["npm i demo-tool"], narration: "Install it with one command." },
    { type: "cards", heading: "Features", items: ["Fast start", { title: "Typed", meta: "TS" }], narration: "Two features, shown as cards." },
    { type: "table", heading: "Modes", columns: ["Mode", "Effect"], rows: [["a", "b"]], narration: "A small table." },
    { type: "terminal", lines: ["$ demo run", { text: "ok", kind: "ok" }], narration: "A terminal replay of a real run." },
    { type: "cta", heading: "demo-tool", lines: "github.com/x/demo-tool", narration: "Try it today." },
  ],
});

const { normalize, validate } = await import("../lib/storyboard.mjs");
const { captions, timeline, writeProject } = await import("../lib/compose.mjs");

test("a well-formed storyboard validates after normalize", () => {
  const board = normalize(sample());
  assert.deepEqual(validate(board), []);
  assert.deepEqual(board.scenes[2].items[0], { title: "Fast start" });
  assert.deepEqual(board.scenes[4].lines[0], { text: "$ demo run" });
  assert.deepEqual(board.scenes[5].lines, ["github.com/x/demo-tool"]);
  assert.equal(board.voice, "English_expressive_narrator", "defaults are filled in");
});

test("validate names each problem precisely", () => {
  const board = normalize(sample());
  board.scenes[0].type = "hologram";
  delete board.scenes[1].narration;
  board.scenes[3].rows = [["only-one"]];
  board.scenes[4].narration = Array(60).fill("word").join(" ");
  const problems = validate(board);
  assert.ok(problems.some(p => p.startsWith("scenes[0].type: unknown")));
  assert.ok(problems.includes("scenes[1].narration: required"));
  assert.ok(problems.some(p => p.startsWith("scenes[3].rows[0]: needs 2 cells")));
  assert.ok(problems.some(p => p.startsWith("scenes[4].narration: keep it under")));
});

test("timeline places scenes back to back, padded around the voice", () => {
  const board = normalize(sample());
  const { scenes, total } = timeline(board, [3, 2, 9, 1, 4, 2]);
  for (let i = 1; i < scenes.length; i++) {
    assert.equal(scenes[i].start, Math.round((scenes[i - 1].start + scenes[i - 1].duration) * 1000) / 1000);
    assert.ok(scenes[i].voiceAt > scenes[i].start);
  }
  assert.ok(scenes[2].duration >= 9 + 0.35, "a long voice clip stretches its scene");
  assert.ok(scenes[3].duration >= 6, "short clips still get the scene type's minimum");
  assert.equal(total, Math.round(scenes.reduce((n, s) => n + s.duration, 0) * 1000) / 1000);
});

test("captions split long sentences and fill the voice span", () => {
  const scene = { narration: "Short one. This second sentence is long enough that it has to be broken, somewhere near the middle, into two captions.", voiceAt: 2, voice: 6 };
  const caps = captions(scene);
  assert.equal(caps[0].text, "Short one.");
  assert.ok(caps.length === 3);
  assert.equal(caps[0].start, 2);
  const end = caps.at(-1).start + caps.at(-1).duration;
  assert.ok(Math.abs(end - 8) < 0.05, `captions end with the voice (got ${end})`);
});

test("captions do not split at the dot inside a version number", () => {
  const caps = captions({ narration: "From DeepSeek V4.1 and Kimi K2.7 Code to GLM. Done.", voiceAt: 0, voice: 4 });
  assert.deepEqual(caps.map(c => c.text), ["From DeepSeek V4.1 and Kimi K2.7 Code to GLM.", "Done."]);
});

test("writeProject emits a seekable HyperFrames composition with local assets", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reel-"));
  const board = normalize(sample());
  // An image scene, with a 1×1 PNG fixture.
  fs.writeFileSync(path.join(dir, "shot.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  board.scenes.splice(5, 0, { type: "image", src: "shot.png", heading: "Look", narration: "A screenshot." });
  const out = path.join(dir, "project");
  const { scenes, total } = writeProject(board, board.scenes.map(() => 2), out, dir);
  const html = fs.readFileSync(path.join(out, "index.html"), "utf8");

  assert.match(html, new RegExp(`data-composition-id="main" data-start="0" data-duration="${total}"`));
  assert.equal((html.match(/class="clip scene /g) ?? []).length, scenes.length);
  assert.match(html, /window\.__timelines\["main"\] = tl;/);
  assert.match(html, /gsap\.timeline\(\{ paused: true \}\)/);
  assert.doesNotMatch(html, /Math\.random|Date\.now|https?:\/\/cdn/, "deterministic and offline");
  assert.match(html, /class="clip cap"/);
  for (const f of ["gsap.min.js", "inter-latin-700-normal.woff2", "jetbrains-mono-latin-500-normal.woff2", "scene5.png"]) {
    assert.ok(fs.existsSync(path.join(out, "assets", f)), `${f} copied`);
  }
  assert.ok(html.includes("&lt;") || !html.includes("<your"), "text is escaped");
  const timing = JSON.parse(fs.readFileSync(path.join(out, "timing.json"), "utf8"));
  assert.equal(timing.scenes.length, scenes.length);
});

/* --------------------------------------------------------- GMI client mocks */

async function mockGmi(handler) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const json = body ? JSON.parse(body) : null;
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: json });
    const [status, payload, type = "application/json"] = await handler(req, json, seen);
    res.writeHead(status, { "content-type": type });
    res.end(typeof payload === "string" || Buffer.isBuffer(payload) ? payload : JSON.stringify(payload));
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise(r => server.close(r)) };
}

test("runJob submits, polls to success, and finds the media URL", async t => {
  let polls = 0;
  const mock = await mockGmi((req, json) => {
    if (req.method === "POST") return [200, { request_id: "r1", status: "dispatched", model: json.model }];
    polls++;
    return [200, polls < 2 ? { request_id: "r1", status: "processing" } : { request_id: "r1", status: "success", outcome: { audio_url: "https://x/y.mp3", format: "mp3" } }];
  });
  t.after(mock.close);
  process.env.GMI_QUEUE_URL = `${mock.url}/q`;
  const { runJob, mediaUrl } = await import(`../lib/gmi.mjs?q=${Date.now()}`);
  const job = await runJob("minimax-tts-speech-2.8-hd", { text: "hi", voice_id: "v" }, { intervalMs: 10 });
  assert.equal(mediaUrl(job.outcome, "audio"), "https://x/y.mp3");
  // Video jobs return a thumbnail too; the video must win, wherever it sits.
  const video = { thumbnail_image_url: "https://s/thumb.jpg", video_url: "https://s/clip.mp4" };
  assert.equal(mediaUrl(video, "video"), "https://s/clip.mp4");
  assert.equal(mediaUrl({ medias: [{ url: "https://s/a.jpg" }, { url: "https://s/b.mp4?sig=1" }] }, "video"), "https://s/b.mp4?sig=1");
  assert.throws(() => mediaUrl({ thumbnail_image_url: "https://s/thumb.jpg" }, "video"), /no video URL/u);
  assert.equal(mock.seen[0].url, "/q/requests");
  assert.deepEqual(mock.seen[0].body, { model: "minimax-tts-speech-2.8-hd", payload: { text: "hi", voice_id: "v" } });
  assert.equal(mock.seen[0].auth, "Bearer test-key");
  assert.equal(mock.seen.at(-1).url, "/q/requests/r1");
});

test("runJob surfaces a failed job and does not retry a 4xx", async t => {
  const mock = await mockGmi(req => (req.method === "POST"
    ? [400, { error: "invalid params, voice id wrong" }]
    : [500, {}]));
  t.after(mock.close);
  process.env.GMI_QUEUE_URL = `${mock.url}/q`;
  const { runJob } = await import(`../lib/gmi.mjs?q4=${Date.now()}`);
  await assert.rejects(runJob("m", {}, { intervalMs: 10 }), /HTTP 400.*voice id wrong/u);
  assert.equal(mock.seen.length, 1, "4xx is final");
});

test("plan asks the model to repair an invalid draft once", async t => {
  const good = sample();
  const bad = { project: "demo-tool", scenes: [{ type: "title", heading: "x" }] };
  let call = 0;
  const mock = await mockGmi((req, json) => {
    call++;
    assert.equal(json.response_format.type, "json_object");
    const content = JSON.stringify(call === 1 ? bad : good);
    return [200, { choices: [{ message: { role: "assistant", content: `Here you go:\n${content}` } }] }];
  });
  t.after(mock.close);
  process.env.GMI_BASE_URL = `${mock.url}/v1`;
  const { plan } = await import(`../lib/plan.mjs?p=${Date.now()}`);
  const { board, problems } = await plan("# demo-tool\nIt does one thing.");
  assert.deepEqual(problems, []);
  assert.equal(board.scenes.length, good.scenes.length);
  assert.equal(call, 2);
  const repair = mock.seen[1].body.messages.at(-1).content;
  assert.match(repair, /scenes: need 3-10/u);
  assert.match(mock.seen[0].body.messages[0].content, /No superlatives/u, "the prompt forbids marketing language");
});
