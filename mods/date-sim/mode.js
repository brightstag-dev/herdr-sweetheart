// mode.js: the agent's permission mode, for the Auto button by the Model and Effort pills
// (Sweetheart, 2026-12-14, at the person's request): Claude Code's auto mode, and Codex's
// "Approve for me" (below). Pure, with hc passed in, so it can be tested with node on a live terminal.
//
// Claude Code shows its mode on the line under its prompt box: "⏵⏵ auto mode on (shift+tab to
// cycle)", "⏸ manual mode on · ? for shortcuts", "⏵⏵ accept edits on", "⏸ plan mode on",
// "⏵⏵ bypass permissions on". Shift+Tab steps through them; tested 2026-12-14 the order was
// auto → manual → accept edits → plan → auto. There is no command for it, so the button presses
// Shift+Tab (`hc keys`) and reads the screen after each press until it shows the mode wanted.
const NAMES = { "auto mode": "auto", "manual mode": "manual", "accept edits": "acceptEdits", "plan mode": "plan", "bypass permissions": "bypass" };
export const MODE_LABEL = { auto: "Auto", manual: "Manual", acceptEdits: "Accept edits", plan: "Plan", bypass: "Bypass permissions",
  ask: "Ask for approval", full: "Full Access", readOnly: "Read Only" };
const FOOTER = /^\s+\S+\s+(auto mode|manual mode|accept edits|plan mode|bypass permissions) on\b/;

// The mode shown under the last prompt box (a "❯" line) of an `hc read`, or null when there's
// none on screen, e.g. while a menu or a question has replaced the prompt.
export function modeOf(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  let prompt = -1;
  for (let k = lines.length - 1; k >= 0; k--) if (lines[k].startsWith("❯")) { prompt = k; break; }
  if (prompt < 0) return null;
  for (let k = lines.length - 1; k > prompt; k--) {
    const m = lines[k].match(FOOTER);
    if (m) return NAMES[m[1]];
  }
  return null;
}

// Turns auto mode on (on: true) or off (to manual: one press from auto). hc(args) resolves to
// { code, stdout, stderr }; remember(mode) is told each mode seen. Resolves with null, or why it
// didn't happen. Stops if a full turn of the cycle never reaches auto (the session doesn't offer it).
export async function setAutoMode(hc, terminal, on, remember = () => {}) {
  const read = async () => {
    const r = await hc(["read", terminal]);
    return r.code === 0 ? modeOf(r.stdout) : null;
  };
  try {
    let now = await read();
    if (!now) return "Claude Code's mode isn't on its screen. Close any menu it has open, then try again.";
    remember(now);
    const done = m => on ? m === "auto" : m !== "auto";
    const seen = new Set([now]);
    while (!done(now)) {
      const k = await hc(["keys", terminal, "shift+tab"]);
      if (k.code !== 0) return (k.stderr || k.stdout || `hc keys exited with ${k.code}`).trim().split("\n").pop();
      let next = null;
      for (let i = 0; i < 10 && (!next || next === now); i++) next = await read();
      if (!next || next === now) return "Claude Code didn't change its mode.";
      now = next;
      remember(now);
      if (!done(now) && seen.has(now)) return "This Claude Code session doesn't offer auto mode.";
      seen.add(now);
    }
    return null;
  } catch (e) {
    return String(e?.message ?? e);
  }
}

// Codex (tested on codex-cli 0.177.4, 2026-12-14). Its auto mode is "Approve for me" in
// /permissions ("Only ask for actions detected as potentially unsafe"); the list is
//   Update Model Permissions
//   › 1. Ask for approval (current)  Read and edit workspace files…
//     2. Approve for me              Only ask for actions detected as potentially unsafe
//     3. Full Access …   4. Read Only …
//   enter select · esc back
// and a digit picks at once, printing "• Permission selection requested: Approve for me". It holds
// for this session only (config.toml is untouched). Shift+Tab is Plan mode there, not this, and
// nothing on Codex's screen shows the mode, so it is read from the latest of those lines, and
// from the list's "(current)" whenever the button opens it. The list opens while Codex works too,
// and esc there only closes it; esc anywhere else would interrupt, so it is pressed only with the
// list on screen. /permissions is typed only into an empty prompt: Codex's footer says
// "? for shortcuts" only then (typing into a draft would add to it).
const CODEX = { "Approve for me": "auto", "Ask for approval": "ask", "Full Access": "full", "Read Only": "readOnly" };
const CODEX_PICKED = /^• Permission selection requested: (.+?)\s*$/gm;
export function codexModeOf(text) {
  let last = null;
  for (const m of String(text ?? "").matchAll(CODEX_PICKED)) last = m[1];
  return last ? CODEX[last] ?? null : null;
}
const picks = text => [...String(text ?? "").matchAll(CODEX_PICKED)].length;
const lastLine = text => String(text ?? "").split(/\r?\n/).map(l => l.trimEnd()).filter(Boolean).pop() ?? "";
// The open /permissions list: [{ key: "2", label: "Approve for me", current }], or null when it isn't
// the last thing on screen.
export function codexPicker(text) {
  const lines = String(text ?? "").split(/\r?\n/).map(l => l.trimEnd()).filter(Boolean);
  if (!/enter select/.test(lines[lines.length - 1] ?? "")) return null;
  let head = -1;
  for (let k = lines.length - 1; k >= 0; k--) if (lines[k].trim() === "Update Model Permissions") { head = k; break; }
  if (head < 0) return null;
  const opts = [];
  for (const l of lines.slice(head + 1)) {
    const m = l.match(/^[›\s]\s*(\d)\. (.+?)(?: \(current\))?(?:\s{2,}|$)/);
    if (m) opts.push({ key: m[1], label: m[2].trim(), current: l.includes("(current)") });
  }
  return opts.length ? opts : null;
}

// Codex's half of setAutoMode: on picks "Approve for me", off "Ask for approval".
export async function setCodexAuto(hc, terminal, on, remember = () => {}) {
  const screen = async () => { const r = await hc(["read", terminal]); return r.code === 0 ? r.stdout : null; };
  const failed = r => (r.stderr || r.stdout || `hc exited with ${r.code}`).trim().split("\n").pop();
  try {
    let s = await screen();
    if (s === null) return "Couldn't read Codex's screen.";
    if (!lastLine(s).includes("? for shortcuts")) return "Codex's prompt isn't empty. Send or clear what's typed there, then try again.";
    const before = picks(s);
    let k = await hc(["keys", terminal, ..."/permissions".split("")]);
    if (k.code !== 0) return failed(k);
    k = await hc(["keys", terminal, "enter"]);
    if (k.code !== 0) return failed(k);
    let opts = null;
    for (let i = 0; i < 15 && !opts; i++) opts = codexPicker(s = await screen());
    if (!opts) {
      // Left as typed (the prompt shows "/permissions"): take it back out.
      if (/^› \/permissions\s*$/m.test(s ?? "")) await hc(["keys", terminal, ...Array(12).fill("backspace")]);
      return "Codex didn't open its permissions list.";
    }
    const want = on ? "Approve for me" : "Ask for approval";
    const cur = opts.find(o => o.current), target = opts.find(o => o.label === want);
    if (cur && CODEX[cur.label]) remember(CODEX[cur.label]);
    if (!target || cur === target) {
      if (codexPicker(await screen())) await hc(["keys", terminal, "esc"]);
      return target ? null : `Codex's permissions list has no "${want}".`;
    }
    k = await hc(["keys", terminal, target.key]);
    if (k.code !== 0) return failed(k);
    for (let i = 0; i < 15; i++) {
      s = await screen();
      if (s && picks(s) > before && codexModeOf(s) === CODEX[want]) { remember(CODEX[want]); return null; }
    }
    return "Codex didn't confirm the change.";
  } catch (e) {
    return String(e?.message ?? e);
  }
}
