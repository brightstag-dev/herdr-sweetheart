// Data for the Usage panel: `node usage.js [--force]` prints one JSON object.
//
// Claude: Anthropic's usage service, the source of Claude Code's /usage screen
// (every limit, including model-scoped weekly ones). It uses Claude Code's own
// sign-in from ~/.claude/.credentials.json and never renews it: an expired token
// waits for Claude Code to renew it. The service is undocumented and may change.
//
// Codex: the limits Codex reports with each reply (event_msg "token_count", its "rate_limits"),
// read from the end of its newest session logs in ~/.codex/sessions. They are as of Codex's last
// reply anywhere on this machine, so they can lag; reading them asks no service.
//
// Answers are kept in .cache/usage-cache.json beside this file, and a service is asked
// at most every REFRESH_MS (any number of panels share it); --force asks now.
// When a service fails, the last numbers are kept with the error beside them.
const fs = require("fs");
const os = require("os");
const path = require("path");

// In the hidden .cache folder, not beside this file: Herdr reloads a mod when a file in its folder
// changes, and the reloaded panel ran this again, which wrote the cache again, so the panel
// reloaded several times a second and flashed (2026-12-14).
const CACHE = path.join(__dirname, ".cache", "usage-cache.json");
const CREDENTIALS = path.join(os.homedir(), ".claude", ".credentials.json");
const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
const REFRESH_MS = 5 * 60 * 1000;
const force = process.argv.includes("--force");

function readCache() {
  try { return JSON.parse(fs.readFileSync(CACHE, "utf8")); } catch { return {}; }
}

// Only when something changed (Codex is read on every run and is usually the same).
function writeCache(cache, before) {
  try {
    if (JSON.stringify(cache) === JSON.stringify(before)) return;
    fs.mkdirSync(path.dirname(CACHE), { recursive: true });
    const tmp = `${CACHE}.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(cache));
    fs.renameSync(tmp, CACHE);
  } catch { /* still printed */ }
}

function claudeLabel(l) {
  if (l.kind === "session") return "Session (5 hours)";
  if (l.kind === "weekly_all") return "Week, all models";
  const scope = [l.model, l.surface].filter(Boolean).join(" ");
  return scope ? `Week, ${scope}` : l.kind.replace(/_/g, " ");
}

async function claude(previous) {
  const out = { ...previous, tried_at: Date.now() };
  let token;
  try {
    const oauth = JSON.parse(fs.readFileSync(CREDENTIALS, "utf8")).claudeAiOauth ?? {};
    if (!oauth.accessToken) return { ...out, error: "Claude Code is not signed in" };
    if (oauth.expiresAt && oauth.expiresAt < Date.now()) return { ...out, error: "sign-in expired; Claude Code renews it on its next reply" };
    token = oauth.accessToken;
  } catch { return { ...out, error: "no Claude Code sign-in found" }; }
  try {
    const response = await fetch(USAGE_URL, {
      headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20", "User-Agent": "herdr-usage-panel" },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return { ...out, error: `usage service answered HTTP ${response.status}` };
    const body = await response.json();
    if (!Array.isArray(body.limits)) return { ...out, error: "usage service sent no limits" };
    const order = { session: 0, weekly_all: 1 };
    const limits = body.limits
      .map(l => {
        const shaped = {
          kind: l.kind,
          model: l.scope?.model?.display_name ?? null,
          surface: l.scope?.surface ?? null,
        };
        return {
          label: claudeLabel(shaped),
          percent: typeof l.percent_precise === "number" ? l.percent_precise : l.percent,
          resets_at: l.resets_at ? Date.parse(l.resets_at) : null,
          order: order[l.kind] ?? 2,
        };
      })
      .sort((a, b) => a.order - b.order);
    return { tried_at: out.tried_at, at: Date.now(), limits, error: null };
  } catch (e) {
    return { ...out, error: String(e?.message ?? e) };
  }
}

// Jira Automation: Atlassian meters automation in steps (Free: 150 a month since
// 2026-12-03) and shows the count only on its Usage page: its API refuses API
// tokens. What can be seen from here is the runs Jira's rules started on GitHub
// (repository_dispatch), each of which used at least one step. Allowance, reset
// day and repos come from usage-config.json.
function readConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, "usage-config.json"), "utf8")); } catch { return {}; }
}

// The current period: from the reset day of this month (00:00 UTC) to the next.
function period(resetDay, now = new Date()) {
  const day = Math.min(28, Math.max(1, resetDay || 1));
  let start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day);
  if (start > now.getTime()) start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, day);
  const s = new Date(start);
  return { start, end: Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, day) };
}

async function jira(previous) {
  const config = readConfig().jira ?? {};
  const { execFile } = require("child_process");
  const { start, end } = period(config.resetDay);
  const since = new Date(start).toISOString().slice(0, 10);
  const out = {
    tried_at: Date.now(), site: config.site ?? null, allowance: config.allowance ?? null,
    unit: config.unit ?? "steps", plan: config.plan ?? null, period_start: start, resets_at: end,
  };
  const repos = config.dispatchRepos ?? [];
  const counts = await Promise.all(repos.map(repo => new Promise(resolve => {
    execFile("gh", ["run", "list", "-R", repo, "--event", "repository_dispatch", "--created", `>=${since}`,
      "--limit", "1000", "--json", "conclusion"], { timeout: 20000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return resolve({ repo, error: (stderr || err.message).trim().split("\n")[0] });
      try { resolve({ repo, runs: JSON.parse(stdout).length }); } catch (e) { resolve({ repo, error: String(e.message) }); }
    });
  })));
  const errors = counts.filter(c => c.error);
  return {
    ...out,
    at: Date.now(),
    dispatches: counts.reduce((n, c) => n + (c.runs ?? 0), 0),
    repos: counts,
    error: errors.length ? errors.map(c => `${c.repo}: ${c.error}`).join("; ") : null,
    // Keep the last good count when GitHub can't be reached.
    ...(errors.length === counts.length && counts.length && previous?.dispatches != null && previous.period_start === start
      ? { dispatches: previous.dispatches } : {}),
  };
}

// Codex's newest rate_limits report: { at, plan, limits: [{ label, percent, resets_at, order }] } or an error.
function codexLabel(minutes) {
  if (minutes === 300) return "Session (5 hours)";
  if (minutes === 10080) return "Week";
  if (!minutes) return "Limit";
  return minutes % 1440 === 0 ? `${minutes / 1440} days` : `${Math.round(minutes / 60)} hours`;
}
function codex() {
  const root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "sessions");
  const logs = [];
  const walk = (d, left) => {
    let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const x of list) {
      const p = path.join(d, x.name);
      if (x.isDirectory()) { if (left > 0) walk(p, left - 1); }
      else if (x.name.endsWith(".jsonl")) { try { logs.push({ p, m: fs.statSync(p).mtimeMs }); } catch {} }
    }
  };
  walk(root, 3);
  if (!logs.length) return { tried_at: Date.now(), error: "no Codex sessions found" };
  let best = null;
  for (const { p } of logs.sort((a, b) => b.m - a.m).slice(0, 6)) {
    const fd = fs.openSync(p, "r");
    try {
      const size = fs.fstatSync(fd).size, n = Math.min(size, 1024 * 1024), buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, size - n);
      const lines = buf.toString("utf8").split("\n");
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].includes('"rate_limits":{')) continue;
        try {
          const e = JSON.parse(lines[i]), r = e.payload?.rate_limits ?? e.payload?.info?.rate_limits, at = Date.parse(e.timestamp);
          if (r && (!best || at > best.at)) best = { at, r };
          break;
        } catch { /* a line cut by the read: try the one before */ }
      }
    } finally { fs.closeSync(fd); }
  }
  if (!best) return { tried_at: Date.now(), error: "Codex hasn't reported its limits yet" };
  const limits = [best.r.primary, best.r.secondary].filter(Boolean).map((l, i) => ({
    label: codexLabel(l.window_minutes), percent: l.used_percent ?? 0,
    resets_at: l.resets_at ? l.resets_at * 1000 : null, order: i,
  }));
  return { tried_at: Date.now(), at: best.at, plan: best.r.plan_type ?? null, limits,
    error: best.r.rate_limit_reached_type ? `limit reached: ${best.r.rate_limit_reached_type}` : null };
}

const due = (part) => force || !part || Date.now() - (part.tried_at ?? 0) >= REFRESH_MS;

(async () => {
  const cache = readCache();
  const next = { ...cache };
  const work = [];
  if (due(cache.claude)) work.push(claude(cache.claude).then(r => (next.claude = r)));
  if (due(cache.jira)) work.push(jira(cache.jira).then(r => (next.jira = r)));
  await Promise.all(work);
  next.codex = codex(); // local and cheap: read every time
  writeCache(next, cache);
  process.stdout.write(JSON.stringify(next));
})();
