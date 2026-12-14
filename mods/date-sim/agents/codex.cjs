// Codex's conversation logs ("rollouts"), for the dialogue view (see agents/index.cjs).
// Its log is $CODEX_HOME/sessions/YYYY/MM/DD/rollout-<time>-<session id>.jsonl (CODEX_HOME is
// ~/.codex unless set). hook/session.cjs, registered as a Codex hook in ~/.codex/hooks.json,
// records which one each Herdr terminal writes (Codex asks once, at start, to trust new hooks).
// Read as written by codex-cli 0.177: each finished item is an event_msg "item_completed"
// (UserMessage, AgentMessage, CommandExecution, FileChange, ...). Older Codex wrote event_msg
// "user_message" / "agent_message" instead; those are read when a log has no items.
// A question (request_user_input_async) is an AgentMessage with `questions` that ends the turn:
// the answer is your next message, so the dialogue answers it by sending one (ask.by "message").
const fs = require("fs"), path = require("path"), os = require("os");
const { tail, head, recorded, startedMs, othersLogs, newestLogs, actsLine, yourText, shapeQuestions } = require("./common.cjs");

const HOME = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
const ROOT = path.join(HOME, "sessions");
const owns = file => path.resolve(file).toLowerCase().startsWith(ROOT.toLowerCase() + path.sep);
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// The log the hook recorded; failing that, the newest log started in the terminal's folder since
// the terminal started that no other terminal's hook claims. Codex writes its log only once the
// first message is sent, so a fresh session has none yet: then nothing, never an older session's.
// (With two hookless Codex sessions started in one folder, the guess can still be the other's.)
const begun = text => Date.parse(text.match(/"timestamp":"([^"]+)"/)?.[1] ?? "");
function find({ terminal, cwd }) {
  const started = startedMs(terminal), SLACK = 5000; // clocks: the log's stamp vs the core's
  const after = f => started === null || !(begun(head(f)) < started - SLACK);
  const r = recorded("sessions", terminal);
  // A record from before this terminal started is another terminal's that had the same address.
  if (r?.transcript && owns(r.transcript) && fs.existsSync(r.transcript) && after(r.transcript)) return r.transcript;
  if (!cwd) return null;
  const taken = othersLogs(terminal);
  for (const f of newestLogs(ROOT, 30, 3)) {
    if (taken.has(path.resolve(f).toLowerCase())) continue;
    const text = head(f);
    if (started !== null && begun(text) < started - SLACK) continue; // begun before this terminal
    const m = text.match(/^\{[^\n]*?"type":"session_meta"[^\n]*?"cwd":("(?:[^"\\]|\\.)*")/);
    try { if (m && same(JSON.parse(m[1]), cwd)) return f; } catch {}
  }
  return null;
}

const pathsOf = changes => Object.keys(changes ?? {});
// A finished item as a step for the "act" line, or null for items that aren't one.
function act(it) {
  switch (it.type) {
    case "CommandExecution": return { verb: "ran" };
    case "FileChange": {
      const all = Object.entries(it.changes ?? {});
      const verb = all.length && all.every(([, c]) => c?.type === "add") ? "wrote" : "edited";
      return all.length === 1 ? { verb, file: all[0][0] } : { verb, file: pathsOf(it.changes).join("|") || null };
    }
    case "ImageView": return { verb: "looked at", file: String(it.path ?? "").replace(/^file:\/+/, "") };
    case "WebSearch": return { verb: "used", name: "web search" };
    case "McpToolCall": return { verb: "used", name: String(it.tool ?? it.name ?? "a tool") };
    case "Extension": return { verb: "used", name: String(it.kind ?? "an extension").replace(/[._]generation$/, "").replace(/[._]/g, " ") };
    default: return /ToolCall$|Call$/.test(it.type ?? "") ? { verb: "used", name: it.type.replace(/ToolCall$|Call$/, "") } : null;
  }
}

const textOf = content => (Array.isArray(content) ? content : []).map(c => c?.text ?? "").filter(Boolean).join("\n");
const imagesIn = content => (Array.isArray(content) ? content : []).filter(c => /image/i.test(c?.type ?? "")).length;

function read(file, { max = 40 } = {}) {
  const lines = tail(file);
  const out = [];
  let pending = [];
  const flush = at => {
    if (!pending.length) return;
    // A FileChange of several files counts each.
    const steps = pending.flatMap(s => s.file?.includes("|") ? s.file.split("|").map(f => ({ ...s, file: f })) : [s]);
    out.push({ kind: "act", text: actsLine(steps), at }); pending = [];
  };
  const her = (text, at) => { if (text?.trim()) { flush(at); out.push({ kind: "her", text, at }); } };
  const you = (text, images, at) => { const t = yourText(text, images); if (t) { flush(at); out.push({ kind: "you", text: t, at }); } };
  const items = lines.some(l => l.includes('"item_completed"'));
  for (const line of lines) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.type !== "event_msg") continue;
    const p = e.payload ?? {}, at = e.timestamp;
    if (items) {
      if (p.type !== "item_completed" || !p.item) continue;
      const it = p.item;
      if (it.type === "UserMessage") you(textOf(it.content), imagesIn(it.content), at);
      else if (it.type === "AgentMessage") {
        const questions = shapeQuestions((it.questions ?? []).map(q => ({ question: q?.title ?? q?.question, header: q?.header, options: q?.options ?? [] })));
        if (questions.length) { flush(at); out.push({ kind: "ask", text: questions.map(q => q.question).join("\n\n"), at, tid: it.id, questions, answers: null }); }
        else her(textOf(it.content), at);
      } else { const s = act(it); if (s) pending.push(s); }
    } else if (p.type === "user_message") you(p.message, (p.images ?? []).length + (p.local_images ?? []).length, at);
    else if (p.type === "agent_message") her(p.message, at);
    else if (p.type === "exec_command_end") pending.push({ verb: "ran" });
    else if (p.type === "patch_apply_end") pending.push({ verb: "edited", file: pathsOf(p.changes).join("|") || null });
  }
  flush(null);
  // A question is waiting while it is the last thing said: your next message answers it.
  let ask = null;
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].kind === "you") break;
    if (out[i].kind === "ask") { ask = { tid: out[i].tid, questions: out[i].questions, at: out[i].at, by: "message" }; break; }
  }
  const session = path.basename(file).match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i)?.[1]
    ?? head(file).match(/"session_id":"([^"]+)"/)?.[1] ?? null;
  return { items: out.slice(-max), ask, session };
}

module.exports = { key: "codex", match: /codex/i, owns, find, read };
