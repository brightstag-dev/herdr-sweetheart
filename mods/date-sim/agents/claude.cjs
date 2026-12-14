// Claude Code's conversation logs, for the dialogue view (see agents/index.cjs).
// Its log is ~/.claude/projects/<cwd, as letters and dashes>/<session id>.jsonl. hook/session.cjs
// (a Claude Code hook) records which one each Herdr terminal writes. An AskUserQuestion is logged
// only once it is answered, so hook/ask.cjs records it as it is asked, in .cast/asks/<terminal>.json.
const fs = require("fs"), path = require("path"), os = require("os");
const { tail, recorded, newestLogs, actsLine, yourText, shapeQuestions } = require("./common.cjs");

const ROOT = path.join(os.homedir(), ".claude", "projects");
const owns = file => path.resolve(file).toLowerCase().startsWith(ROOT.toLowerCase() + path.sep);

// The log hook/session.cjs recorded; failing that, the newest one in the terminal's project
// folder whose title (Claude Code's "ai-title") is the tab's topic.
function find({ terminal, cwd, title }) {
  const r = recorded("sessions", terminal);
  if (r?.transcript && owns(r.transcript) && fs.existsSync(r.transcript)) return r.transcript;
  if (!cwd || !title) return null;
  for (const f of newestLogs(path.join(ROOT, cwd.replace(/[^A-Za-z0-9]/g, "-")))) {
    const lines = tail(f, 256 * 1024);
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"ai-title"')) continue;
      try { if (JSON.parse(lines[i]).aiTitle === title) return f; } catch {}
      break;
    }
  }
  return null;
}

const VERB = { Bash: "ran", PowerShell: "ran", Read: "read", Edit: "edited", Write: "wrote", Grep: "searched", Glob: "searched" };
const act = u => ({ verb: VERB[u.name] ?? "used", name: u.name.replace(/^mcp__[^_]+__/, ""), file: u.input?.file_path ?? u.input?.path ?? u.input?.pattern });

function humanText(c) {
  const blocks = typeof c === "string" ? [{ type: "text", text: c }] : Array.isArray(c) ? c : [];
  let text = blocks.filter(b => b.type === "text").map(b => b.text).join("\n");
  const cmd = text.match(/<command-name>([^<]*)<\/command-name>/);
  if (cmd) text = [cmd[1], text.match(/<command-args>([^<]*)<\/command-args>/)?.[1]].filter(Boolean).join(" ");
  if (/^<(local-command|bash-|task-notification|system-reminder)/.test(text.trim())) return null;
  return yourText(text, blocks.filter(b => b.type === "image").length);
}

function read(file, { max = 40, terminal } = {}) {
  const out = [], answered = new Map(); // AskUserQuestion's tool call id -> its answers ("cancelled" with none)
  let pending = [];
  const flush = at => { if (pending.length) { out.push({ kind: "act", text: actsLine(pending.map(act)), at }); pending = []; } };
  for (const line of tail(file)) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.isSidechain || e.isMeta || e.isCompactSummary) continue;
    const c = e.message?.content;
    // A message sent while she works goes into her turn as she goes: Claude Code logs it as a
    // "queued_command" attachment, not a user line (2026-12-13, Claude Code 2.1.3xx). Without
    // this it never showed, and its "sending" bubble stayed under every reply after it.
    const q = e.type === "attachment" ? e.attachment : null;
    if (q?.type === "queued_command" && (q.commandMode ?? "prompt") === "prompt" && (!q.origin || q.origin.kind === "human")) {
      const text = humanText(q.prompt);
      if (text) { flush(e.timestamp); out.push({ kind: "you", text, at: e.timestamp }); }
      continue;
    }
    if (e.type === "user") {
      if (Array.isArray(c) && c.some(b => b.type === "tool_result")) {
        for (const b of c) if (b.type === "tool_result" && b.tool_use_id) answered.set(b.tool_use_id, e.toolUseResult?.answers ?? "cancelled");
        continue;
      }
      if (e.origin && e.origin.kind !== "human") continue;
      const text = humanText(c);
      if (!text) continue;
      flush(e.timestamp);
      out.push({ kind: "you", text, at: e.timestamp });
    } else if (e.type === "assistant" && Array.isArray(c)) {
      for (const b of c) {
        if (b.type === "tool_use") {
          if (b.name === "AskUserQuestion") {
            flush(e.timestamp);
            const questions = shapeQuestions(b.input?.questions);
            if (questions.length) out.push({ kind: "ask", text: questions.map(q => q.question).join("\n\n"), at: e.timestamp, tid: b.id, questions });
          } else pending.push(b);
        } else if (b.type === "text" && b.text?.trim()) {
          flush(e.timestamp);
          const last = out[out.length - 1];
          // One reply can arrive as several text blocks of the same message: join them.
          if (last?.kind === "her" && last.id === e.message.id) last.text += `\n\n${b.text}`;
          else out.push({ kind: "her", text: b.text, at: e.timestamp, id: e.message.id });
        }
      }
    }
  }
  flush(null);
  for (const it of out) if (it.kind === "ask") it.answers = answered.get(it.tid) ?? null;
  // A question still waiting for its answer, from hook/ask.cjs's record while the log has none.
  let ask = null;
  const r = recorded("asks", terminal);
  if (r?.tid && !answered.has(r.tid) && (!r.transcript || path.resolve(r.transcript) === path.resolve(file))) {
    const questions = shapeQuestions(r.questions);
    if (questions.length) ask = { tid: r.tid, questions, at: r.at, by: "keys" };
  }
  return { items: out.slice(-max).map(({ id, ...rest }) => rest), ask, session: path.basename(file).replace(/\.jsonl$/i, "") };
}

module.exports = { key: "claude", match: /claude/i, owns, find, read };
