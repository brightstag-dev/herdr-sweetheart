// What the agents' log readers (agents/<key>.cjs) share. See agents/index.cjs for what a reader is.
const fs = require("fs"), path = require("path");

const TAIL = 3 * 1024 * 1024; // logs grow to hundreds of MB: only their end is read
const CAST = path.join(__dirname, "..", ".cast");

// The last `bytes` of a JSON-lines file, as lines (the first, cut mid-line, dropped).
function tail(file, bytes = TAIL) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size, start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString("utf8").split("\n");
    if (start > 0) lines.shift();
    return lines.filter(Boolean);
  } finally { fs.closeSync(fd); }
}

// The start of a file, as text (a log's header line can be too long to read whole).
function head(file, bytes = 16 * 1024) {
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(bytes);
    return buf.subarray(0, fs.readSync(fd, buf, 0, bytes, 0)).toString("utf8");
  } finally { fs.closeSync(fd); }
}

const okTerminal = t => /^[A-Za-z0-9_.-]+$/.test(t ?? "");

// What the hooks (hook/*.cjs) recorded for a terminal: { transcript, session, cwd, at } or null.
function recorded(kind, terminal) {
  if (!okTerminal(terminal)) return null;
  try { return JSON.parse(fs.readFileSync(path.join(CAST, kind, `${terminal}.json`), "utf8")); } catch { return null; }
}

// When Herdr started the terminal (epoch ms, from `hc get`), or null. A log begun before it
// belongs to some earlier session, never to this terminal's.
function startedMs(terminal) {
  if (!okTerminal(terminal)) return null;
  try {
    const out = require("child_process").execFileSync("hc", ["get", terminal], { timeout: 3000, encoding: "utf8", windowsHide: true });
    const ms = JSON.parse(out).created_ms;
    return typeof ms === "number" ? ms : null;
  } catch { return null; }
}

// The logs the hooks recorded for every terminal but this one (another terminal's log is never this one's).
function othersLogs(terminal) {
  const dir = path.join(CAST, "sessions"), out = new Set();
  let files = []; try { files = fs.readdirSync(dir); } catch {}
  for (const f of files) {
    if (f === `${terminal}.json`) continue;
    try { const t = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).transcript; if (t) out.add(path.resolve(t).toLowerCase()); } catch {}
  }
  return out;
}

// Every ".jsonl" file under dir, newest first, at most `limit`, looking at most `depth` folders down.
function newestLogs(dir, limit = 20, depth = 0) {
  const out = [];
  const walk = (d, left) => {
    let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const x of list) {
      const p = path.join(d, x.name);
      if (x.isDirectory()) { if (left > 0) walk(p, left - 1); }
      else if (x.name.endsWith(".jsonl")) { try { out.push({ f: p, m: fs.statSync(p).mtimeMs }); } catch {} }
    }
  };
  walk(dir, depth);
  return out.sort((a, b) => b.m - a.m).slice(0, limit).map(x => x.f);
}

// "ran 3 commands · read main.js · edited 2 files". acts: [{ verb, file?, name? }], where verb is
// "ran", "read", "edited", "wrote", "searched", "looked at" or "used" (with the tool's name).
function actsLine(acts) {
  const groups = new Map();
  for (const u of acts) { const g = groups.get(u.verb) ?? []; g.push(u); groups.set(u.verb, g); }
  return [...groups].map(([verb, g]) => {
    if (verb === "ran") return `ran ${g.length === 1 ? "a command" : `${g.length} commands`}`;
    if (verb === "used") return `used ${[...new Set(g.map(u => u.name))].join(", ")}`;
    const files = [...new Set(g.map(u => path.basename(String(u.file ?? ""))).filter(Boolean))];
    return `${verb} ${files.length === 1 ? files[0] : `${files.length || g.length} files`}`;
  }).join(" · ");
}

// Your message as the dialogue shows it: images as 🖼, text sent through `hc send` from another
// terminal unwrapped from its <hc from="…"> tag. null when nothing is left to show.
function yourText(text, images = 0) {
  let t = String(text ?? "").replace(/\[Image #\d+\]\s*/g, "");
  t = t.replace(/^\s*<hc from="[^"]*">([\s\S]*)<\/hc>\s*$/, "$1").trim();
  // Claude Code logs pasted text wrapped in <pasted_content id="…"> … </pasted_content id="…">
  // (2026-12-13). Unwrapped, it shows as sent, and its "sending" bubble finds it: with the tags
  // the two never matched, so the bubble stayed under every reply after it.
  t = t.replace(/<pasted_content id="([^"]*)">\r?\n?([\s\S]*?)\r?\n?<\/pasted_content id="\1">/g, "$2").trim();
  // Files attached in the dialogue (main.js FILES_KEY) end the message as one "Attached:" line of
  // quoted paths: shown as 📎 and each file's name.
  t = t.replace(/(^|\n)Attached: ((?:"[^"]+"(?:, )?)+)\s*$/, (_m, pre, list) =>
    `${pre}${[...list.matchAll(/"([^"]+)"/g)].map(m => `📎 ${path.basename(m[1].replace(/\\/g, "/"))}`).join("  ")}`).trim();
  if (images) t = `${"🖼 ".repeat(images)}${t}`.trim();
  return t || null;
}

// Questions in the one shape the dialogue draws: [{ question, header, multiSelect, options: [{ label, description }] }].
const shapeQuestions = qs => (Array.isArray(qs) ? qs : []).filter(q => q?.question).map(q => ({
  question: String(q.question), header: String(q.header ?? ""), multiSelect: Boolean(q.multiSelect),
  options: (q.options ?? []).map(o => typeof o === "string" ? { label: o, description: "" }
    : { label: String(o?.label ?? ""), description: String(o?.description ?? "") }),
}));

module.exports = { TAIL, CAST, tail, head, okTerminal, recorded, startedMs, othersLogs, newestLogs, actsLine, yourText, shapeQuestions };
