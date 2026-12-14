// Reads a cast folder into the date-sim mod: node import-cast.cjs <cast folder> <herdr app home>
//
// Any folder under <cast folder>, at any depth, that holds card.png is one character.
// Its name is the folder's name without anything in parentheses ("Aiko (Alt)" -> "Aiko").
// Its files, all PNG and all the same size and shape (16:9, as 1672x941):
//   background.png              the scene behind the character, one for every look (optional)
//   card.png + icon.png         the character's plain look: the card is drawn over the
//                               background, the icon (square) is its face chip
//   card_<mood>.png + icon_<mood>.png   its other looks, by mood name; a card or icon
//                               without its pair is skipped
//
// The window shows one picture, so each card is drawn over the background here, once, by
// compose-stage.ps1 (only when either changed): that "stage" is what the window shows. Without
// a background.png the card alone is the stage. image() loads only files under the app home, so
// the stages and icons go to mods/date-sim/.cast/sets/<id>/, a hidden folder: writing there
// doesn't reload the mod.
// Prints JSON: { folder, set, characters: [{ id, name, folder, background,
//   variants: [{ mood, stage, icon }] }], warnings }.
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const [src, appHome] = process.argv.slice(2);
if (!src || !appHome) { console.error("usage: node import-cast.cjs <cast folder> <herdr app home>"); process.exit(2); }
if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) { console.error(`Not a folder: ${src}`); process.exit(1); }

const root = path.resolve(src);
const set = crypto.createHash("sha1").update(root.toLowerCase()).digest("hex").slice(0, 10);
const setRel = `mods/date-sim/.cast/sets/${set}`;
const dest = path.join(appHome, ...setRel.split("/"));
const abs = rel => path.join(appHome, ...rel.split("/"));
const warnings = [];
const characters = [];
const wanted = new Set(); // every file the set should hold, absolute
const compose = []; // stages to draw: { background, card, out }

const mtime = p => fs.statSync(p).mtimeMs;
const fresh = (out, ...from) => fs.existsSync(out) && from.every(f => mtime(out) >= mtime(f));

function copy(from, to) {
  wanted.add(path.resolve(to));
  const a = fs.statSync(from);
  const b = fs.existsSync(to) ? fs.statSync(to) : null;
  if (b && b.size === a.size && b.mtimeMs >= a.mtimeMs) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  fs.utimesSync(to, a.atime, a.mtime);
}

function walk(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { warnings.push(`Couldn't read ${dir}: ${e.message}`); return; }
  const files = new Map(entries.filter(e => e.isFile()).map(e => [e.name.toLowerCase(), e.name]));
  if (files.has("card.png")) leaf(dir, files);
  else if (files.has("banner.png")) warnings.push(`${path.relative(root, dir) || dir}: has banner.png but no card.png (banners are now called card.png and card_<mood>.png)`);
  for (const e of entries) if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") walk(path.join(dir, e.name));
}

function leaf(dir, files) {
  const rel = path.relative(root, dir).split(path.sep).join("/") || path.basename(dir);
  const folderName = path.basename(dir);
  const name = folderName.replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim() || folderName;
  const to = file => `${setRel}/${rel}/${file}`;
  const from = file => path.join(dir, file);
  const take = file => { copy(from(file), abs(to(file))); return to(file); };
  const background = files.has("background.png") ? from(files.get("background.png")) : null;

  // The picture the window shows for a card: drawn over the background, or the card itself.
  const stage = (cardFile, mood) => {
    if (!background) return take(cardFile);
    const out = to(mood ? `stage_${mood}.png` : "stage.png");
    wanted.add(path.resolve(abs(out)));
    if (!fresh(abs(out), background, from(cardFile))) compose.push({ background, card: from(cardFile), out: abs(out) });
    return out;
  };

  if (!files.has("icon.png")) warnings.push(`${rel}: no icon.png (the card stands in for it)`);
  const variants = [{ mood: "", stage: stage(files.get("card.png"), ""), icon: files.has("icon.png") ? take(files.get("icon.png")) : null }];
  const moods = new Set();
  for (const lower of files.keys()) {
    const m = lower.match(/^(card|icon)_(.+)\.png$/);
    if (m) moods.add(m[2]);
  }
  for (const mood of [...moods].sort()) {
    const c = files.get(`card_${mood}.png`), i = files.get(`icon_${mood}.png`);
    if (c && i) variants.push({ mood, stage: stage(c, mood), icon: take(i) });
    else warnings.push(`${rel}: ${c ?? i} has no ${c ? "icon" : "card"}_${mood}.png, so it's skipped`);
  }
  characters.push({ id: `f:${rel}`, name, folder: rel, background: background ? path.basename(background) : null, variants });
}

walk(root);
characters.sort((a, b) => a.folder.localeCompare(b.folder));

if (compose.length) {
  const jobs = path.join(os.tmpdir(), `date-sim-compose-${process.pid}.json`);
  fs.writeFileSync(jobs, JSON.stringify(compose));
  try {
    execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "compose-stage.ps1"), jobs], { stdio: ["ignore", "ignore", "pipe"], timeout: 600000 });
  } catch (e) {
    console.error(`Couldn't draw the cards over their backgrounds: ${String(e.stderr || e.message).trim()}`);
    process.exit(1);
  } finally { try { fs.unlinkSync(jobs); } catch {} }
}

// Drop pictures the folder no longer has.
(function prune(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { prune(p); try { fs.rmdirSync(p); } catch {} }
    else if (!wanted.has(path.resolve(p))) { try { fs.unlinkSync(p); } catch {} }
  }
})(dest);

process.stdout.write(JSON.stringify({ folder: root, set, characters, warnings }));
