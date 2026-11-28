/**
 * GMI Cloud client: chat completions on the Inference Engine, and the
 * request queue that runs speech and music models. Zero dependencies.
 *
 * Both hosts take the same key: Authorization: Bearer $GMI_API_KEY.
 */
import fs from "node:fs";

export const CHAT_BASE = process.env.GMI_BASE_URL ?? "https://api.gmi-serving.com/v1";
export const QUEUE_BASE = process.env.GMI_QUEUE_URL ?? "https://console.gmicloud.ai/api/v1/ie/requestqueue/apikey";

function key() {
  const value = process.env.GMI_API_KEY;
  if (!value) throw new Error("GMI_API_KEY is not set. Export your GMI Cloud API key first.");
  return value;
}

async function request(url, init = {}, timeoutMs = 120_000) {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", authorization: `Bearer ${key()}`, ...init.headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) {
    const error = new Error(`HTTP ${res.status} ${url.replace(/^https:\/\/[^/]+/u, "")}: ${text.slice(0, 300)}`);
    error.status = res.status;
    throw error;
  }
  return text ? JSON.parse(text) : {};
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Retry 5xx and network errors; 4xx is the caller's mistake and is final. */
async function withRetry(fn, { retries = 3, log = () => {}, label = "request" } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const transient = !error.status || error.status >= 500;
      if (attempt >= retries || !transient) throw error;
      log(`${label}: ${error.message.slice(0, 90)} — retrying`);
      await sleep(2000 * (attempt + 1));
    }
  }
}

/** One non-streamed chat completion; returns the assistant text. */
export async function chat({ model, messages, json = false, maxTokens = 8192, extra = {}, log }) {
  const body = { model, messages, max_tokens: maxTokens, ...extra };
  if (json) body.response_format = { type: "json_object" };
  const out = await withRetry(
    () => request(`${CHAT_BASE}/chat/completions`, { method: "POST", body: JSON.stringify(body) }, 300_000),
    { log, label: `chat ${model}` },
  );
  const text = out.choices?.[0]?.message?.content;
  if (typeof text !== "string") throw new Error(`chat ${model}: no message content in response`);
  return text;
}

/**
 * Submit a request-queue job (speech, music, images) and wait for it.
 * @returns the finished job; `job.outcome` carries the media URLs.
 */
export async function runJob(model, payload, { intervalMs = 3000, timeoutMs = 900_000, log = () => {} } = {}) {
  const job = await withRetry(
    () => request(`${QUEUE_BASE}/requests`, { method: "POST", body: JSON.stringify({ model, payload }) }),
    { log, label: `submit ${model}` },
  );
  const started = Date.now();
  let last = job;
  while (!["success", "failed", "cancelled"].includes(last.status)) {
    if (Date.now() - started > timeoutMs) throw new Error(`${model} job ${job.request_id} timed out (${last.status})`);
    await sleep(intervalMs);
    last = await withRetry(() => request(`${QUEUE_BASE}/requests/${job.request_id}`), { log, label: "poll" });
  }
  if (last.status !== "success") {
    throw new Error(`${model} job ${job.request_id} ended ${last.status}: ${JSON.stringify(last.outcome ?? {}).slice(0, 300)}`);
  }
  log(`${model} job ${job.request_id} done`);
  return last;
}

/** The first audio/image/video URL in a job outcome. */
export function mediaUrl(outcome) {
  if (typeof outcome?.audio_url === "string") return outcome.audio_url;
  const urls = [];
  (function walk(value) {
    if (typeof value === "string" && /^https?:\/\//u.test(value)) urls.push(value);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  })(outcome);
  return urls.find(u => /\.(mp3|wav|flac|m4a|png|jpe?g|webp|mp4)(\?|$)/iu.test(u)) ?? urls[0];
}

export async function download(url, file) {
  const res = await withRetry(async () => {
    const r = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!r.ok) {
      const error = new Error(`download HTTP ${r.status}`);
      error.status = r.status;
      throw error;
    }
    return r;
  }, { label: "download" });
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}
