/**
 * The storyboard: the one file a reel is made from. It is plain JSON, so a
 * person can review or hand-edit what the model drafted before anything is
 * voiced or rendered.
 *
 * {
 *   "project": "my-tool", "accent": "#2dd4bf",
 *   "voice": "English_expressive_narrator",       // GMI TTS voice_id
 *   "music": "soft lo-fi piano, 85 BPM, ...",      // GMI music prompt
 *   "scenes": [ { "type": "title", "heading": "...", "narration": "..." }, ... ]
 * }
 *
 * Every scene has `narration` (spoken, and shown as captions) and may set
 * `speech` to change only what the voice reads (e.g. "V four point one" for
 * "V4.1"). Scene types and their fields are listed in SCENE_FIELDS.
 */

export const SCENE_FIELDS = Object.freeze({
  title: { required: ["heading"], optional: ["kicker", "sub"] },
  // A generated video clip (GMI text-to-video) with an optional title on top.
  // `prompt` describes the footage; `src` is filled in once it is generated.
  broll: { required: ["prompt"], optional: ["heading", "kicker", "sub", "src"] },
  command: { required: ["commands"], optional: ["heading", "note"] },
  cards: { required: ["heading", "items"], optional: [] },
  table: { required: ["heading", "columns", "rows"], optional: [] },
  terminal: { required: ["lines"], optional: ["heading", "title"] },
  image: { required: ["src"], optional: ["heading", "caption"] },
  stat: { required: ["value", "label"], optional: ["sub"] },
  cta: { required: ["heading"], optional: ["lines", "handle"] },
});

export const LIMITS = Object.freeze({ scenes: [3, 10], items: 8, rows: 6, lines: 16, commands: 4, narrationWords: 40 });

export const DEFAULTS = Object.freeze({
  accent: "#2dd4bf",
  voice: "English_expressive_narrator",
  music: "Soft, warm instrumental background music for a calm tech product video: gentle felt piano, airy synth pads, light lo-fi beat, 85 BPM, hopeful and relaxed, no vocals",
});

/** @returns {string[]} problems; empty when the storyboard is usable. */
export function validate(board) {
  const problems = [];
  if (!board || typeof board !== "object") return ["storyboard is not an object"];
  if (typeof board.project !== "string" || !board.project.trim()) problems.push("project: missing");
  if (board.accent && !/^#[0-9a-f]{6}$/iu.test(board.accent)) problems.push("accent: must be #rrggbb");
  const scenes = board.scenes;
  if (!Array.isArray(scenes)) return [...problems, "scenes: must be an array"];
  if (scenes.length < LIMITS.scenes[0] || scenes.length > LIMITS.scenes[1]) {
    problems.push(`scenes: need ${LIMITS.scenes[0]}-${LIMITS.scenes[1]}, got ${scenes.length}`);
  }
  scenes.forEach((scene, i) => {
    const at = `scenes[${i}]`;
    const spec = SCENE_FIELDS[scene?.type];
    if (!spec) return problems.push(`${at}.type: unknown "${scene?.type}" (use ${Object.keys(SCENE_FIELDS).join(", ")})`);
    for (const field of spec.required) {
      if (scene[field] === undefined || scene[field] === "" || (Array.isArray(scene[field]) && !scene[field].length)) {
        problems.push(`${at}.${field}: required for ${scene.type}`);
      }
    }
    if (typeof scene.narration !== "string" || !scene.narration.trim()) problems.push(`${at}.narration: required`);
    else if (scene.narration.split(/\s+/u).length > LIMITS.narrationWords) {
      problems.push(`${at}.narration: keep it under ${LIMITS.narrationWords} words`);
    }
    if (scene.items && (!Array.isArray(scene.items) || scene.items.length > LIMITS.items)) problems.push(`${at}.items: up to ${LIMITS.items}`);
    if (scene.rows && (!Array.isArray(scene.rows) || scene.rows.length > LIMITS.rows)) problems.push(`${at}.rows: up to ${LIMITS.rows}`);
    if (scene.lines && (!Array.isArray(scene.lines) || scene.lines.length > LIMITS.lines)) problems.push(`${at}.lines: up to ${LIMITS.lines}`);
    if (scene.commands && (!Array.isArray(scene.commands) || scene.commands.length > LIMITS.commands)) problems.push(`${at}.commands: up to ${LIMITS.commands}`);
    if (scene.type === "table" && Array.isArray(scene.rows) && Array.isArray(scene.columns)) {
      scene.rows.forEach((row, r) => {
        if (!Array.isArray(row) || row.length !== scene.columns.length) problems.push(`${at}.rows[${r}]: needs ${scene.columns.length} cells`);
      });
    }
  });
  return problems;
}

/** Fill defaults and normalise loose shapes the model tends to produce. */
export function normalize(board) {
  const out = { ...DEFAULTS, ...board };
  out.scenes = (board.scenes ?? []).map(scene => {
    const s = { ...scene };
    if (s.type === "cards") s.items = (s.items ?? []).map(it => (typeof it === "string" ? { title: it } : it));
    if (s.type === "terminal") s.lines = (s.lines ?? []).map(l => (typeof l === "string" ? { text: l } : l));
    if (s.type === "cta" && typeof s.lines === "string") s.lines = [s.lines];
    return s;
  });
  return out;
}
