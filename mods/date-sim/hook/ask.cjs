// Claude Code hook (PreToolUse, matcher AskUserQuestion) for Sweetheart's dialogue view.
// Claude Code writes a question to its conversation log only once it is answered, so the
// dialogue can't show the choices from there. Inside a Herdr terminal ($HC_TERMINAL_ID) this
// records the question as it is asked, in ../.cast/asks/<terminal>.json:
// { tid, questions, session, at }. dialogue.cjs shows it until the log has its answer.
// Outside Herdr it does nothing. It never prints (that could change the tool call) and always
// exits 0, so it can't hold a session up.
const fs = require("fs"), path = require("path");
const terminal = String(process.env.HC_TERMINAL_ID ?? "").trim();
if (!/^[A-Za-z0-9_.-]+$/.test(terminal)) process.exit(0);
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", c => { raw += c; });
process.stdin.on("end", () => {
  try {
    const e = JSON.parse(raw || "{}");
    if (e.tool_name !== "AskUserQuestion" || !Array.isArray(e.tool_input?.questions)) return;
    const dir = path.join(__dirname, "..", ".cast", "asks");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${terminal}.json`), JSON.stringify({
      tid: e.tool_use_id ?? null, questions: e.tool_input.questions,
      session: e.session_id ?? null, transcript: e.transcript_path ?? null, at: new Date().toISOString(),
    }));
  } catch { /* never block the agent */ }
});
setTimeout(() => process.exit(0), 3000).unref();
