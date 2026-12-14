// tune.js: the Model and Effort pickers on the chat box's bottom bar (Sweetheart, 2026-12-12, at
// the person's request), for Claude Code and Codex (tuneSpec), and the theme's default model and
// effort for new Claude Code agents.
//
// Modelled on mods/chat-pane (Claude Chat's pane header), and sharing its record of what each
// terminal last showed (shared "chat-pane.seen"), so both layouts agree. A choice types Claude
// Code's own command into the agent's terminal with `hc send`, which waits for an unfinished
// draft and refuses while the agent is asking something. Nothing is guessed: until a terminal
// has shown its model or effort, the button says "Model" or "Effort".
import { hc, exec, appHome, shared, setShared, terminals, layoutOptions, readTextFile } from "herdr";
import { modeOf, codexModeOf, setAutoMode as stepMode, setCodexAuto } from "./mode.js";

export const TUNE = {
  model: {
    title: "Model",
    command: value => `/model ${value}`,
    choices: [
      { value: "fable", label: "Fable", hint: "Most capable" },
      { value: "opus", label: "Opus", hint: "Deep work" },
      { value: "sonnet", label: "Sonnet", hint: "Balanced" },
      { value: "haiku", label: "Haiku", hint: "Fastest" },
    ],
  },
  effort: {
    title: "Effort",
    command: value => `/effort ${value}`,
    choices: [
      { value: "low", label: "Low", hint: "Quick" },
      { value: "medium", label: "Medium", hint: "Balanced" },
      { value: "high", label: "High", hint: "Thorough" },
      { value: "xhigh", label: "Extra high", hint: "Deeper" },
      { value: "max", label: "Max", hint: "Maximum" },
    ],
  },
};

// Codex (2026-12-12): `/model <slug> --reasoning=<level>` sets both for this session only
// (tested on codex-cli 0.177.4; `/model <slug>` alone resets the effort to the model's default,
// so a model choice carries the effort along when the new model has it). Its models and their
// effort levels come from Codex's own cache, ~/.codex/models_cache.json (those it lists, in its
// order), read by loadCodexModels. Its status line says both: "GPT-6.3-Astra high · <folder>".
const CODEX_EFFORT = {
  low: ["Low", "Quick"], medium: ["Medium", "Balanced"], high: ["High", "Thorough"], xhigh: ["Extra high", "Deeper"],
  max: ["Max", "Maximum"], ultra: ["Ultra", "Hands work to agents"], persistent: ["Persistent", "Long-running"], default: ["Default", "Its own default"],
};
let codexModels = []; // [{ slug, name, hint, levels, defaultLevel }]
let codexLoaded = 0;
export async function loadCodexModels() {
  if (Date.now() - codexLoaded < 60000 && codexModels.length) return;
  codexLoaded = Date.now();
  try {
    const home = (await exec("node", ["-e", "process.stdout.write(process.env.CODEX_HOME||require('os').homedir()+'/.codex')"], { timeout: 5000 })).stdout.trim();
    const j = JSON.parse(await readTextFile(`${home}/models_cache.json`));
    codexModels = (j.models ?? []).filter(m => m.slug && m.visibility !== "hide").sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))
      .map(m => ({ slug: m.slug, name: m.display_name ?? m.slug, hint: String(m.description ?? "").replace(/\.$/, "").split(/[.,]/)[0].slice(0, 34),
        levels: (m.supported_reasoning_levels ?? []).map(l => l.effort), defaultLevel: m.default_reasoning_level ?? null }));
  } catch { /* keep what was loaded */ }
}
const codexModelOf = seen => {
  const v = String(seen ?? "").toLowerCase();
  return v ? codexModels.find(m => m.slug === v || m.name.toLowerCase() === v) ?? null : null;
};
function codexSpec(terminal) {
  const now = seenTune(terminal), model = codexModelOf(now.model);
  const levels = model?.levels?.length ? model.levels : ["low", "medium", "high", "xhigh", "max"];
  return {
    note: "Codex keeps this for this session only.",
    model: {
      title: "Model",
      command: slug => {
        const e = (now.effort ?? "").toLowerCase(), next = codexModels.find(m => m.slug === slug);
        return `/model ${slug}${e && e !== "default" && next?.levels.includes(e) ? ` --reasoning=${e}` : ""}`;
      },
      choices: codexModels.map(m => ({ value: m.slug, label: m.name, hint: m.hint })),
    },
    effort: {
      title: "Effort",
      command: level => `/model --reasoning=${level}`,
      choices: levels.map(l => ({ value: l, label: CODEX_EFFORT[l]?.[0] ?? l, hint: l === model?.defaultLevel ? "Its default" : CODEX_EFFORT[l]?.[1] ?? "" })),
    },
  };
}

// The pickers for an agent of this kind (kinds.js keys), for this terminal, or null when it has none.
export function tuneSpec(kind, terminal) {
  if (kind === "claude") return { ...TUNE, note: "Claude Code also keeps this as its default for new sessions." };
  if (kind === "codex") return codexSpec(terminal);
  return null;
}

// Shared with chat-pane: { [terminal]: { model, effort, mode } }; mode (Claude Code's permission
// mode, mode.js) is only Sweetheart's.
const SEEN = "chat-pane.seen";
export const seenTune = terminal => shared(SEEN)?.[terminal] ?? {};
export function rememberTune(terminal, found) {
  const all = shared(SEEN) ?? {};
  const now = { ...all[terminal], ...found };
  if (JSON.stringify(now) === JSON.stringify(all[terminal] ?? {})) return;
  const live = new Set(terminals().map(t => t.address));
  const next = Object.fromEntries(Object.entries(all).filter(([address]) => live.has(address)));
  next[terminal] = now;
  setShared(SEEN, next);
}

// What the button says: the model as the terminal showed it ("Fable 5.2"), the effort by its label.
export function tuneLabel(terminal, kind) {
  const v = seenTune(terminal)[kind];
  if (!v) return null;
  if (kind === "effort") return TUNE.effort.choices.find(c => c.value === v.toLowerCase())?.label ?? CODEX_EFFORT[v.toLowerCase()]?.[0] ?? v;
  return v;
}
export function isCurrentTune(terminal, kind, choice) {
  const current = (seenTune(terminal)[kind] ?? "").toLowerCase();
  return current !== "" && (current === choice.value || current.startsWith(choice.label.toLowerCase()));
}

// chat-pane's readTune: the start banner ("Fable 5.2 with xhigh effort"), the commands' own
// answers and the effort mark above the prompt; the latest one on screen wins.
const LEVELS = "low|medium|high|xhigh|max";
function readTune(text) {
  const last = patterns => {
    let best = null;
    for (const [pattern, group] of patterns) for (const m of text.matchAll(pattern)) {
      if (!best || m.index >= best.index) best = { index: m.index, value: m[group].trim() };
    }
    return best?.value ?? null;
  };
  const banner = new RegExp(`^[\\s\\u2580-\\u259f]+(\\S[^\\n]*?) with (${LEVELS}) effort\\b`, "gm");
  const model = last([[banner, 1], [/^\s{0,4}⎿\s+Set model to (.+?)(?: and saved.*)?$/gm, 1]]);
  const effort = last([
    [banner, 2],
    [new RegExp(`^\\s{0,4}⎿\\s+Set effort level to (${LEVELS})\\b`, "gm"), 1],
    [new RegExp(`^\\s{20,}Set effort level to (${LEVELS}) \\([^\\n]*\\n─{10,}`, "gm"), 1],
    [new RegExp(`^\\s{20,}\\S (${LEVELS}) · /effort[ \\t]*\\n─{10,}`, "gm"), 1],
  ]);
  return { model: model && model.length <= 28 ? model : null, effort };
}

// Codex's status line, the last one on screen: "  GPT-6.3-Astra high · ~\\folder · topic".
function readCodexTune(text) {
  const levels = Object.keys(CODEX_EFFORT).join("|");
  let best = null;
  for (const m of text.matchAll(new RegExp(`^  (\\S[^\\n·]*?) (${levels})(?: · |\\s*$)`, "gm"))) best = m;
  return best ? { model: best[1].trim(), effort: best[2] } : { model: null, effort: null };
}

// Reads the terminal's screen and records the model and effort it shows. Claude Code shows the
// model only in its start banner and /model's answer, so with neither on screen the model comes
// from the end of the agent's log instead (tune-model.cjs: its latest reply's model). Codex shows
// both on its status line. Resolves when done.
export async function scanTune(terminal, kind = "claude") {
  try {
    if (kind === "codex") await loadCodexModels();
    const r = await hc(["read", terminal]);
    if (r.code !== 0) return;
    if (kind === "codex") {
      const now = readCodexTune(r.stdout), found = {};
      if (now.model && now.model.length <= 28) found.model = now.model;
      if (now.effort) found.effort = now.effort;
      const mode = codexModeOf(r.stdout);
      if (mode) found.mode = mode;
      if (found.model || found.effort || found.mode) rememberTune(terminal, found);
      return;
    }
    const now = readTune(r.stdout), found = {};
    const mode = modeOf(r.stdout);
    if (mode) found.mode = mode;
    if (!now.model) {
      const m = await exec("node", [`${appHome()}/mods/date-sim/tune-model.cjs`, terminal], { timeout: 10000 }).catch(() => null);
      const name = (m?.stdout ?? "").trim();
      if (name && name.length <= 28) now.model = name;
    }
    if (now.model) found.model = now.model;
    if (now.effort) found.effort = now.effort;
    if (found.model || found.effort || found.mode) rememberTune(terminal, found);
  } catch { /* the label stays as it was */ }
}

// The Auto button: turns auto mode on or off (mode.js): Claude Code's with Shift+Tab, Codex's
// ("Approve for me") in /permissions. Records each mode seen. Resolves with null, or why it didn't happen.
export const AUTO_KINDS = ["claude", "codex"];
export function setAutoMode(terminal, on, kind = "claude") {
  const remember = mode => rememberTune(terminal, { mode });
  return kind === "codex" ? setCodexAuto(hc, terminal, on, remember) : stepMode(hc, terminal, on, remember);
}

// Types a command into the agent's terminal. Resolves with null, or why it didn't go.
export async function sendTune(terminal, text) {
  try {
    const r = await hc(["send", "--json", "--", terminal, text]);
    if (r.code === 0) return null;
    try { return JSON.parse(r.stderr).error.message; }
    catch { return (r.stderr || r.stdout || `hc send exited with ${r.code}`).trim().split("\n").pop(); }
  } catch (e) {
    return String(e?.message ?? e);
  }
}

// The theme's defaults (Settings > Look > Default model / Default effort) as Claude Code's own
// start flags, for a new Claude Code agent's argv. "auto" leaves Claude Code's own default. Unlike
// /model, a flag doesn't change Claude Code's saved default. Copied into new-menu and agent-menu.
export function tuneArgs() {
  const o = layoutOptions();
  const m = o.default_model, e = o.default_effort;
  return [...(m && m !== "auto" ? ["--model", m] : []), ...(e && e !== "auto" ? ["--effort", e] : [])];
}
