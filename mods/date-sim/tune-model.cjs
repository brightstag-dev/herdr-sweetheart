// tune-model.cjs <terminal>: prints the model of the agent's latest reply, from the end of its
// Claude Code log (the log named in .cast/sessions/<terminal>.json, which hook/session.cjs
// writes), as "Opus 5.5"; prints nothing if it can't tell. Used by tune.js when the terminal's
// screen doesn't show the model (Claude Code shows it only in its start banner and /model's answer).
const fs = require("fs"), path = require("path");
try {
  const terminal = String(process.argv[2] ?? "").replace(/[^\w.-]/g, "");
  const rec = JSON.parse(fs.readFileSync(path.join(__dirname, ".cast", "sessions", `${terminal}.json`), "utf8"));
  const fd = fs.openSync(rec.transcript, "r");
  const size = fs.fstatSync(fd).size, len = Math.min(size, 512 * 1024), buf = Buffer.alloc(len);
  fs.readSync(fd, buf, 0, len, size - len);
  fs.closeSync(fd);
  const ids = [...buf.toString("utf8").matchAll(/"model":"(claude-[a-z0-9-]+)"/g)].map(m => m[1]);
  const id = ids[ids.length - 1];
  if (id) {
    const [name, ...nums] = id.replace(/^claude-/, "").replace(/-\d{8}$/, "").split("-");
    process.stdout.write(`${name[0].toUpperCase()}${name.slice(1)}${nums.length ? " " + nums.join(".") : ""}`);
  }
} catch { /* nothing to say */ }
