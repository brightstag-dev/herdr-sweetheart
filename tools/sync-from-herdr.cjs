// Copies the Sweetheart layout from a Herdr home into this repo, leaving out everything personal.
//
//   node tools/sync-from-herdr.cjs [herdr home]
//
// It also refreshes skills/dating-sim from the Codex skill (~/.codex/skills/dating-sim, or
// $CODEX_HOME/skills/dating-sim) when that is installed: only SKILL.md, requirements.txt and
// scripts/pipeline.py, never its bundled Pillow or the characters in its output folder.
//
// The home defaults to $HERDR_APP_HOME, else ~/.config/herdr-app. It replaces layouts/, mods/,
// themes/ and backgrounds/ here; RECIPE.md, README.md and preview.png stay as they are.
// Left out: each mod's dot-folders (.cast holds your characters and the paths of your agents'
// logs, .cache holds pasted images), editor type files, and the Usage panel's own cache and
// Jira settings. The layout's background is reset to the shipped room, because Sweetheart
// writes the shown character's backdrop there. The shipped cast (mods/date-sim/cast, the default
// characters) is kept as it is here unless the Herdr home has its own copy.
const fs = require("fs"), path = require("path"), os = require("os");

const HOME = path.resolve(process.argv[2] ?? process.env.HERDR_APP_HOME ?? path.join(os.homedir(), ".config", "herdr-app"));
const OUT = path.resolve(__dirname, "..");
const MODS = ["date-sim", "chat-side", "chat-tabs", "chat-attach", "chat-files", "chat-changes", "usage", "chat-menu", "sweet-toast"];
// Only Sweetheart's own theme. The light theme used at home ("shire") is from someone else's
// layout (herdr-middle-earth), so the shared layout uses Sweetheart in light mode too.
const THEMES = ["sweetheart"];
const SKIP_FILES = new Set(["gpui-kit.d.ts", "herdr.d.ts", "jsconfig.json", "usage-cache.json", "usage-config.json"]);
const skip = name => name.startsWith(".") || name === "node_modules" || SKIP_FILES.has(name) || /\.(bak|log)$/.test(name);

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (skip(e.name)) continue;
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b);
    else if (e.isFile()) fs.copyFileSync(a, b);
  }
}

const CAST = path.join(OUT, "mods", "date-sim", "cast"), CAST_KEEP = path.join(OUT, ".cast-keep");
const keepCast = fs.existsSync(CAST) && !fs.existsSync(path.join(HOME, "mods", "date-sim", "cast"));
if (keepCast) { fs.rmSync(CAST_KEEP, { recursive: true, force: true }); fs.renameSync(CAST, CAST_KEEP); }
for (const dir of ["layouts", "mods", "themes", "backgrounds"]) fs.rmSync(path.join(OUT, dir), { recursive: true, force: true });

const layout = JSON.parse(fs.readFileSync(path.join(HOME, "layouts", "sweetheart.json"), "utf8"));
layout.background = { ...layout.background, image: "backgrounds/sweetheart/room.png" };
layout.theme = { light: "sweetheart", dark: "sweetheart" };
// Link handlers that aren't part of this package (cockpit, at home) are dropped.
if (Array.isArray(layout.link_handlers)) layout.link_handlers = layout.link_handlers.filter(m => MODS.includes(m));
delete layout.cloned_from; // names a layout of the home it was made in
delete layout.preview; // the Settings thumbnail is added as layouts/sweetheart.png only once there is a clean one
if (fs.existsSync(path.join(OUT, "preview.png"))) layout.preview = "layouts/sweetheart.png";
fs.mkdirSync(path.join(OUT, "layouts"), { recursive: true });
fs.writeFileSync(path.join(OUT, "layouts", "sweetheart.json"), JSON.stringify(layout, null, 2) + "\n");
if (layout.preview) fs.copyFileSync(path.join(OUT, "preview.png"), path.join(OUT, "layouts", "sweetheart.png"));

for (const m of MODS) copyDir(path.join(HOME, "mods", m), path.join(OUT, "mods", m));
if (keepCast) fs.renameSync(CAST_KEEP, CAST);
fs.mkdirSync(path.join(OUT, "themes"), { recursive: true });
for (const t of THEMES) fs.copyFileSync(path.join(HOME, "themes", `${t}.json`), path.join(OUT, "themes", `${t}.json`));
copyDir(path.join(HOME, "backgrounds", "sweetheart"), path.join(OUT, "backgrounds", "sweetheart"));

const SKILL = path.join(process.env.CODEX_HOME ?? path.join(os.homedir(), ".codex"), "skills", "dating-sim");
const SKILL_FILES = ["SKILL.md", "requirements.txt", path.join("scripts", "pipeline.py")];
if (SKILL_FILES.every(f => fs.existsSync(path.join(SKILL, f)))) {
  for (const f of SKILL_FILES) {
    const to = path.join(OUT, "skills", "dating-sim", f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(SKILL, f), to);
  }
} else console.log(`No Codex dating-sim skill at ${SKILL}: skills/dating-sim left as it is`);

// Anything that names this machine or its person would be a leak: list it rather than ship it quietly.
const user = os.userInfo().username;
const words = [user, os.homedir().replace(/\\/g, "/"), os.homedir()].filter(w => w && w.length > 2);
const hits = [];
(function scan(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== ".git") scan(p); continue; }
    if (!/\.(js|cjs|json|md|svg|ps1|txt|py)$/.test(e.name) || p === __filename) continue;
    const text = fs.readFileSync(p, "utf8");
    for (const w of words) if (text.toLowerCase().includes(w.toLowerCase())) hits.push(`${path.relative(OUT, p)}: "${w}"`);
  }
})(OUT);
console.log(`Copied Sweetheart from ${HOME}`);
if (hits.length) { console.log("Check these before publishing:\n  " + hits.join("\n  ")); process.exitCode = 1; }
