// The cast: characters (name, image, color, blurb) and which character each agent is.
// Both live in Herdr's shared state (shared.json), as JSON text under "date-sim.*", so every
// copy (scene, nameplate, menu, manager) sees them and re-renders on a change. Not
// localStorage: that is kept per mod *and props*, so each part had its own cast.
// Images people add are copied to .cast/images/ (hidden: writing there doesn't reload the mod).
// Characters from a cast folder (loadFolder) also carry looks: card/icon pairs, see below.
import { terminals, agents as appAgents, setShared, shared, exec, appHome, readTextFile, writeTextFile } from "herdr";
import { lookIndex } from "./mood.js";

export const DEFAULTS = [
  { id: "aiko", name: "Aiko", image: "mods/date-sim/art/aiko.svg", color: "#ff7eb6", blurb: "Cheerful · loves shipping features" },
  { id: "ren", name: "Ren", image: "mods/date-sim/art/ren.svg", color: "#7fa8ff", blurb: "Cool · reads every diff twice" },
  { id: "mika", name: "Mika", image: "mods/date-sim/art/mika.svg", color: "#c9a7ff", blurb: "Gentle · writes the nicest docs" },
  { id: "sora", name: "Sora", image: "mods/date-sim/art/sora.svg", color: "#ffad66", blurb: "Energetic · first to run the tests" },
  { id: "yuki", name: "Yuki", image: "mods/date-sim/art/yuki.svg", color: "#a8c4ff", blurb: "Quiet · knows where every bug hides" },
];

const PALETTE = ["#ff7eb6", "#7fa8ff", "#c9a7ff", "#ffad66", "#a8c4ff", "#7fd8d0", "#ffd27a", "#9fd89a"];

const read = (key, fallback) => {
  try { const v = shared(key); return typeof v === "string" ? JSON.parse(v) : fallback; } catch { return fallback; }
};
const write = (key, value) => { setShared(key, JSON.stringify(value)); };

export function characters() {
  const list = read("date-sim.characters", null);
  return Array.isArray(list) && list.length ? list : DEFAULTS.map(c => ({ ...c }));
}
export const saveCharacters = list => write("date-sim.characters", list);
export const restoreDefaults = () => { write("date-sim.characters", DEFAULTS.map(c => ({ ...c }))); };

// ---------- cast folder ----------
// A folder of characters (see import-cast.cjs): each folder with card.png in it, at any depth,
// is one, with one background.png and its looks as card/icon pairs. The folder's path is kept in .cast/folder.txt, so
// it can be set from outside the app too; the scene reads it again on start and on
// "date-sim.rescan" (palette: Sweetheart: Rescan cast folder).
const folderFile = () => `${appHome()}/mods/date-sim/.cast/folder.txt`;
// The cast that ships in this mod (cast/: the DDLC and LOTR characters) is the default: it is
// the cast until another folder is chosen (no folder.txt yet) and what "Restore default cast"
// brings back. A copy of the mod without that folder falls back to the five built-in characters.
export const shippedFolder = () => `${appHome()}/mods/date-sim/cast`;
export async function castFolder() {
  const saved = await readTextFile(folderFile()).catch(() => null);
  return saved === null ? shippedFolder() : saved.trim();
}
async function setCastFolder(folder) {
  const old = await readTextFile(folderFile()).catch(() => null);
  if ((old ?? "").trim() !== folder) await writeTextFile(folderFile(), folder, old);
  write("date-sim.folder", folder);
}
export const shownFolder = () => read("date-sim.folder", "");

// Reads the folder and makes its characters the cast. Names and colors given in the manager
// are kept for characters the folder still has. Returns the importer's warnings.
export async function loadFolder(folder) {
  const r = await exec("node", [`${appHome()}/mods/date-sim/import-cast.cjs`, folder, appHome()], { timeout: 120000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "The cast folder couldn't be read").trim());
  const got = JSON.parse(r.stdout);
  if (!got.characters.length) throw new Error(`No folder in ${folder} has a card.png`);
  const before = new Map(characters().map(c => [c.id, c]));
  const list = got.characters.map((c, i) => {
    const old = before.get(c.id);
    const base = c.variants[0];
    return {
      id: c.id, folder: c.folder, variants: c.variants,
      name: old?.name ?? c.name,
      color: old?.color ?? PALETTE[i % PALETTE.length],
      blurb: `${c.variants.length} ${c.variants.length === 1 ? "look" : "looks"}`,
      image: base.icon ?? base.stage,
    };
  });
  await setCastFolder(got.folder);
  saveCharacters(list);
  return got.warnings;
}
export async function forgetFolder() {
  try { await loadFolder(shippedFolder()); }
  catch { await setCastFolder(""); restoreDefaults(); }
}

// ---------- looks ----------
// A character from a folder has looks, [{ mood, stage, icon }] with the plain one first (the
// stage is the card drawn over the character's background). Each
// agent moves on to its character's next look every time it finishes a response: it is done or
// idle again after working, or its turn count moved since it last was. Either counts once. So
// the card and the icon always change together, and once per response.
const SETTLED = new Set(["done", "idle"]);
export function trackLooks(list = agents()) {
  const looks = read("date-sim.looks", {});
  let changed = false;
  const put = (address, v) => {
    const was = looks[address];
    if (!was || was.turn !== v.turn || was.i !== v.i || was.working !== v.working) { looks[address] = v; changed = true; }
  };
  for (const a of list) {
    const turn = a.turn ?? 0, was = looks[a.address];
    if (!was) put(a.address, { turn, i: 0, working: a.status === "working" });
    else if (a.status === "working") put(a.address, { ...was, turn, working: true });
    // A finished response keeps its look and is marked for the scene to read its mood
    // (settleLook); the look only moves on by itself when that can't be read.
    else if (SETTLED.has(a.status) && (was.working || turn !== was.turn)) put(a.address, { turn, i: was.i, working: false, pending: true });
  }
  // Forget agents that are gone (not while the list is briefly empty, as at start).
  if (list.length) for (const address of Object.keys(looks)) if (!list.some(a => a.address === address)) { delete looks[address]; changed = true; }
  if (changed) write("date-sim.looks", looks);
  return looks;
}
// Puts the agent on its character's look named mood ("" is the plain one) and keeps it there
// until its next finished response moves it on. A working agent is set one look back, because
// finishing the response it is on moves it one forward. False when the character has no such look.
export function setLook(a, mood) {
  const v = characterFor(a.address)?.variants ?? [], at = v.findIndex(x => (x.mood ?? "") === mood);
  if (at < 0) return false;
  const working = a.status === "working";
  const looks = read("date-sim.looks", {});
  looks[a.address] = { turn: a.turn ?? 0, i: (at - (working ? 1 : 0) + v.length) % v.length, working };
  write("date-sim.looks", looks);
  return true;
}
// Ends a finished response's wait (trackLooks' pending): puts the agent on the look for mood
// (mood.js: lookIndex, with stand-ins), or, when mood is null (its reply couldn't be read), on
// its character's next look as before. Only if that response is still the agent's latest.
export function settleLook(address, turn, mood) {
  const looks = read("date-sim.looks", {}), was = looks[address];
  if (!was?.pending || was.turn !== turn) return;
  const v = characterFor(address)?.variants ?? [];
  const i = mood === null ? was.i + 1 : lookIndex(v, mood);
  looks[address] = { turn, i, working: false, mood: mood ?? undefined };
  write("date-sim.looks", looks);
}
export function lookOf(c, address, looks = read("date-sim.looks", {})) {
  const v = c?.variants;
  return v?.length ? v[(looks[address]?.i ?? 0) % v.length] : null;
}

export function addCharacter(name, image) {
  const list = characters();
  const id = `c${Date.now().toString(36)}`;
  list.push({ id, name, image, color: PALETTE[list.length % PALETTE.length], blurb: "New in town · ready to help" });
  saveCharacters(list);
  return id;
}
export function updateCharacter(id, patch) {
  saveCharacters(characters().map(c => (c.id === id ? { ...c, ...patch } : c)));
}
export function removeCharacter(id) {
  const list = characters().filter(c => c.id !== id);
  if (list.length) saveCharacters(list);
}

// Live top-level agents (sub-agents stay with their parent).
// Their status is the app's (agents()), not the core's (terminals()): the core keeps "done" after
// you've looked, while the app turns a reply you've seen into "idle", here or on another client.
// Each also gets "topic": what the conversation is about, from the title the agent gives its
// terminal (Claude Code names it after the conversation), or null while it has none.
export function agents() {
  const app = new Map(appAgents().map(a => [a.address, a]));
  return terminals().filter(t => t.state === "live" && t.program?.agent && !t.parent)
    .map(t => { const a = app.get(t.address); return { ...t, status: a?.status ?? t.status, topic: topicOf(a ?? t) }; });
}

// As chat-tabs labels its tabs: the title without its status glyph, unless that leaves only a
// path, the terminal's address, the program's name or a user@host prompt.
function topicOf(a) {
  const raw = a?.title ?? "";
  const title = raw.replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
  const path = /^[~/]|^[A-Za-z]:\\/.test(raw.replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const prog = a?.program;
  const telling = title && !path && !title.includes("@") && title !== (a.address ?? a.terminal)
    && title !== prog?.name && title.toLowerCase() !== prog?.key?.toLowerCase();
  return telling ? title : (a?.pane_name ?? null);
}

// Agent address -> character id. A new agent gets a random character from those no agent in
// its space has yet; once every character is in that space, a random one of the least used
// there. (2026-12-14: it used to take the least-used character overall, ties going to the
// first in the cast's order, so nearly every new agent got the first character.)
// An agent's space is the name before the last " / " in its labels.where ("Dev / 2"), as in
// main.js's spaceGroups.
const spaceOf = a => { const w = String(a.labels?.where ?? ""), i = w.lastIndexOf(" / "); return i >= 0 ? w.slice(0, i) : w; };
export function castOf(list = agents()) {
  const chars = characters();
  const saved = read("date-sim.cast", {});
  const ids = new Set(chars.map(c => c.id));
  let changed = false;
  const cast = {};
  for (const a of list) if (ids.has(saved[a.address])) cast[a.address] = saved[a.address];
  const usedIn = space => {
    const used = new Map(chars.map(c => [c.id, 0]));
    for (const b of list) if (b.address in cast && spaceOf(b) === space) used.set(cast[b.address], used.get(cast[b.address]) + 1);
    return used;
  };
  for (const a of list) {
    if (a.address in cast) continue;
    const used = usedIn(spaceOf(a));
    const least = Math.min(...used.values());
    const pool = chars.filter(c => used.get(c.id) === least);
    cast[a.address] = pool[Math.floor(Math.random() * pool.length)].id;
    changed = true;
  }
  if (changed || Object.keys(saved).length !== Object.keys(cast).length) write("date-sim.cast", cast);
  return cast;
}
export function assign(address, id) {
  const cast = read("date-sim.cast", {});
  cast[address] = id;
  write("date-sim.cast", cast);
}

export function characterFor(address) {
  const chars = characters();
  return chars.find(c => c.id === castOf()[address]) ?? chars[0];
}

const LINES = {
  working: ["is concentrating on your request…", "is working hard for you ♥", "hums softly while reading your code…"],
  blocked: ["needs your answer! ♥", "is waiting for you to decide…", "looks up at you, hopeful…"],
  done: ["finished! Come and see? ♥", "has something to show you!", "smiles proudly. It's done!"],
  idle: ["is waiting for you.", "would love a new task ♥", "wonders what you'll ask next…"],
};
export function line(agent) {
  const set = LINES[agent?.status] ?? LINES.idle;
  const seed = [...(agent?.address ?? "")].reduce((n, ch) => n + ch.charCodeAt(0), 0) + (agent?.turn ?? 0);
  return set[seed % set.length];
}
export const hearts = agent => Math.max(1, Math.min(5, Math.floor((agent?.turn ?? 0) / 2) + 1));
export const where = agent => agent?.labels?.where ?? agent?.cwd ?? "";
