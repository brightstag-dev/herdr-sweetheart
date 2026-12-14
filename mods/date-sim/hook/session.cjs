// Agent hook (SessionStart, UserPromptSubmit) for Sweetheart's dialogue view: Claude Code's, in
// ~/.claude/settings.json, and Codex's, in ~/.codex/hooks.json (both send transcript_path). Any
// agent whose hooks send the same fields can use it (see agents/index.cjs).
// Inside a Herdr terminal ($HC_TERMINAL_ID) it records which conversation log that terminal
// is writing, in ../.cast/sessions/<terminal>.json: { transcript, session, cwd, at }.
// Outside Herdr it does nothing. It never prints (SessionStart output would reach the model)
// and always exits 0, so it can't hold a session up.
const fs = require("fs"), path = require("path");
const terminal = String(process.env.HC_TERMINAL_ID ?? "").trim();
if (!/^[A-Za-z0-9_.-]+$/.test(terminal)) process.exit(0);
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", c => { raw += c; });
process.stdin.on("end", () => {
  try {
    const e = JSON.parse(raw || "{}");
    if (!e.transcript_path) return;
    const dir = path.join(__dirname, "..", ".cast", "sessions");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${terminal}.json`);
    const next = { transcript: e.transcript_path, session: e.session_id ?? null, cwd: e.cwd ?? null };
    try { const was = JSON.parse(fs.readFileSync(file, "utf8")); if (was.transcript === next.transcript) return; } catch {}
    fs.writeFileSync(file, JSON.stringify({ ...next, at: new Date().toISOString() }));
  } catch { /* never block the agent */ }
});
setTimeout(() => process.exit(0), 3000).unref();
