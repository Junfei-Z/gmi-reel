/**
 * README → storyboard draft, written by a chat model on GMI Cloud.
 *
 * The model only drafts: the output is plain JSON meant to be read and
 * edited before voicing. The prompt holds it to facts in the README and
 * away from marketing language, because a launch video is a public claim.
 */
import { chat } from "./gmi.mjs";
import { DEFAULTS, LIMITS, SCENE_FIELDS, normalize, validate } from "./storyboard.mjs";

export const PLAN_MODEL = "deepseek-ai/DeepSeek-V4.1-Flash";

const SCHEMA_HELP = Object.entries(SCENE_FIELDS)
  .map(([type, spec]) => `- "${type}": required ${spec.required.join(", ")}${spec.optional.length ? `; optional ${spec.optional.join(", ")}` : ""}`)
  .join("\n");

const SYSTEM = `You write storyboards for short, calm product launch videos (45-70 seconds, English voiceover).
Return ONLY a JSON object:
{ "project": string, "accent": "#rrggbb", "voice": string, "music": string, "scenes": Scene[] }

Scene types (field "type") and their fields:
${SCHEMA_HELP}
Field shapes: commands = string[]; items = [{ "title": string, "meta": string }]; columns = string[];
rows = string[][] (one cell per column); lines = [{ "text": string, "kind": "cmd"|"tool"|"out"|"ok"|"dim" }];
lines on cta = string[]; image.src = a path or URL that appears in the README.

Every scene also has "narration": one or two plain spoken sentences, at most ${LIMITS.narrationWords} words,
which are both read aloud and shown as captions. If the narration contains version numbers, model names or
symbols a voice would stumble on, add "speech" with the same sentence spelled for speaking
(e.g. "V4.1" -> "V four point one", "GLM-5.3" -> "G L M five point three").

Rules:
- ${LIMITS.scenes[0]}-${LIMITS.scenes[1]} scenes. Open with "title", end with "cta".
- Use ONLY facts stated in the README. No invented numbers, features, customers or benchmarks.
- No superlatives or marketing ("best", "fastest", "revolutionary", "game-changing"), no prices, no comparisons
  with competitors, no roadmap or future promises.
- Prefer showing real commands, real model names and real results from the README.
- "voice": use "${DEFAULTS.voice}". "music": a short prompt for soft instrumental background music.`;

function extractJson(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("model reply has no JSON object");
  return JSON.parse(text.slice(start, end + 1));
}

/**
 * Draft a storyboard from README text, asking the model to repair its own
 * output once if validation finds problems.
 */
export async function plan(readme, { model = PLAN_MODEL, notes = "", log = () => {} } = {}) {
  const messages = [
    { role: "system", content: SYSTEM },
    { role: "user", content: `${notes ? `Notes from the author: ${notes}\n\n` : ""}README:\n\n${readme.slice(0, 60_000)}` },
  ];
  let reply = await chat({ model, messages, json: true, log });
  let board = normalize(extractJson(reply));
  let problems = validate(board);
  if (problems.length) {
    log(`draft had ${problems.length} problem(s); asking the model to fix them`);
    messages.push({ role: "assistant", content: reply }, {
      role: "user",
      content: `Fix these problems and return the full corrected JSON only:\n- ${problems.join("\n- ")}`,
    });
    reply = await chat({ model, messages, json: true, log });
    board = normalize(extractJson(reply));
    problems = validate(board);
  }
  return { board, problems };
}
