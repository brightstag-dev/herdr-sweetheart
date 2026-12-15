// date-sim: the Sweetheart layout, a visual-novel look for agents.
//   props.part "scene"     the full-bleed room's foreground: the agent you're on as a big
//                          character, a strip of faces to switch agents, and a Cast button
//   props.part "nameplate" the name tab on top of the floating chat box
//   props.part "menu"      the row of words along the bottom of the chat box
//   props.part "manager"   dialog: pick each agent's character, and add, rename,
//                          re-image or remove characters (palette: Sweetheart: Cast);
//                          load a cast folder (import-cast.cjs)
// A character from a cast folder has no standing art: its current look's card, drawn over its
// background by import-cast.cjs (the "stage"), is the
// whole window's background (the layout root's, set with layout.set), and the face chips show
// the matching icon. Each finished response moves that agent on to the next look.
// Data and art: cast.js (Herdr shared state), art/ (default characters: make-art.cjs; the room:
// make-scene.cjs, rendered to backgrounds/sweetheart/room.png), .cast/images/ (added images),
// .cast/sets/ (copied cast folders) and .cast/folder.txt (the cast folder in use).
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea, TextView, ScrollHandle, Editor, EditorState, SliderState, Slider, SliderTrack, SliderIndicator, SliderThumb } from "gpui-base";
import { fonts, props, theme, focused, spaces, settings, run, openOverlay, closeOverlay, pickFiles, pickFolder, exec, checking, notify, nextCommand, layout, layoutOptions, shared, setShared, appHome , readTextFile, writeTextFile, panes, agents as appAgents, knownAgents, terminals } from "herdr";
import { copyForView, openLightbox } from "./lightbox.js";
import { kindOf } from "./kinds.js";
import { promptText, promptRows, approvalOnScreen } from "./prompt.js";
import { readDraft, clearKeys, onlyProbe, knownPlaceholder, PROBE } from "./draft.js";
import { approvalKeys } from "./approval.js";
import * as fsp from "fs/promises";
import { tuneSpec, loadCodexModels, tuneLabel, isCurrentTune, scanTune, sendTune, rememberTune, tuneArgs, seenTune, setAutoMode, AUTO_KINDS } from "./tune.js";
import { MODE_LABEL } from "./mode.js";
import { agents, castOf, characters, characterFor, assign, addCharacter, updateCharacter, removeCharacter, line, hearts, where, castFolder, shippedFolder, shownFolder, loadFolder, forgetFolder, trackLooks, lookOf, setLook, settleLook } from "./cast.js";
import { classify } from "./mood.js";

const ROOM = "backgrounds/sweetheart/room.png";

// How a face shows its agent's status: the bubble's colours and text (frames: animated text),
// whether it bobs, the halo's colour and pulse, and how far an idle face fades.
const MOOD = {
  working: { bg: "#ffffff", fg: "#e0559b", border: "#f7a8cb", frames: ["♥ · ·", "♥ ♥ ·", "♥ ♥ ♥", "· ♥ ♥", "· · ♥", "· ♥ ·"], ms: 260 }, // no halo: the typing hearts say it already (2026-12-12, at the person's request)
  done: { bg: "#e0559b", fg: "#ffffff", border: "#ffffff", text: "♥ new!", bob: true, halo: "#ff4fa0", period: 1400 },
  blocked: { bg: "#ffd27a", fg: "#7a3d00", border: "#ffffff", text: "!", bob: true, halo: "#ffc24d", period: 800 },
  idle: { fade: 0.72 }, // no bubble, no animation: only the faded face
};

// The status bubble at a face's top right, like a speech bubble with a little tail.
function bubble(address, m) {
  const label = div().h(20).px(7).flex().items_center().justify_center().rounded(10).bg(m.bg)
    .border_2().border_color(m.border).text_size(11).font_bold().text_color(m.fg);
  const text = m.frames ? label.min_w(30).frames(m.frames, m.ms).child(m.frames[0]) : label.child(m.text);
  const tail = div().absolute().left(4).bottom(-3).w(7).h(7).rounded_full().bg(m.bg).border_2().border_color(m.border);
  return div().id(`mood-${address}`).absolute().right(-22).top(-10)
    .when(Boolean(m.bob), el => el.loop("top", { from: -13, to: -6, period: 900 }))
    .child(div().relative().child(tail).child(text));
}
// What a hovered face's conversation is about: a card that drops down from under its name, at
// once, in the nameplate's colours, with a tail up to the face. Anchored at the face's left so a
// long topic runs right, never off the window's left edge. It is the face row's last child, so
// it draws over every face and name (nothing else puts it on top); x is the face's left edge.
// top: where the card starts (by default under the face, the gap and the name).
function topicCard(topic, size, x, top = size + 3 + 18 + 4) {
  // An absolute box shrinks to its anchor's width, so it gets a width that fits the topic on
  // one line (about 8.4 px a character at this size), up to 340 px; longer topics wrap.
  const text = topic ?? "Nothing yet — say hi ♥";
  const width = Math.round(Math.min(340, Math.max(170, text.length * 8.4 + 32)));
  return div().absolute().left(x - 6).top(top)
    .child(div().absolute().left(6 + size / 2 - 7).top(-11).text_size(15).text_color("#f7a8cb").child("▲"))
    .child(div().absolute().left(6 + size / 2 - 5).top(-7).text_size(11).text_color("#fff5fa").child("▲"))
    .child(div().w(width).px(14).py(8).rounded(14).bg("#fff5fa").border_2().border_color("#f7a8cb")
      .child(div().text_size(10).font_semibold().text_color("#d98ab3").child("♥ TALKING ABOUT"))
      .child(div().pt(2).text_size(14).font_bold().text_color("#e0559b").child(text)));
}

// With a "faces" block in the layout (Sweetheart's top strip, 2026-12-12), the faces sit in
// that strip and the topic card drops into the scene under it. The strip tells the scene what
// is hovered through module scope, which every copy of this mod shares: setHover() wakes the
// scene's task waiting on hoverChanged().
// Faces are grouped in a card per space (see chipRow); these place the hovered face's topic card.
const GROUP_GAP = 16, GROUP_CHIP_GAP = 14, GROUP_PAD_L = 10, GROUP_PAD_T = 24; // PAD_T: room for a face's bubble under the name tab
// Space colours as the sidebar keeps them (shared "space.colors", by space id: a theme colour
// name or #rrggbb). Read only: the sidebar assigns them.
const SPACE_MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
function spaceColor(sp) {
  const c = sp ? (shared("space.colors") ?? {})[sp.id] : null;
  if (!c) return "#ff7eb6";
  return c.startsWith("#") ? c : (SPACE_MARK[c] ?? theme()[c] ?? "#ff7eb6");
}
// Agents by space: { id, name, color, active, space, agents } in order, the shown space first.
// An agent's space is the name before the last " / " in its labels.where ("Dev / 2").
function spaceGroups(list) {
  const sps = spaces();
  const tabOf = x => Number(String(x.labels?.where ?? "").split(" / ").pop()) || 0;
  const spaceOf = x => { const w = String(x.labels?.where ?? ""), i = w.lastIndexOf(" / "); return i >= 0 ? w.slice(0, i) : w; };
  const byName = new Map();
  for (const x of list) { const n = spaceOf(x); if (!byName.has(n)) byName.set(n, []); byName.get(n).push(x); }
  const out = [];
  for (const [n, xs] of byName) {
    const sp = sps.find(s => s.name === n) ?? null;
    out.push({ id: sp?.id ?? `n-${n}`, name: n || "?", color: spaceColor(sp), active: Boolean(sp?.active), space: sp,
      order: sp ? sp.index : 1e6, agents: xs.sort((p, q) => tabOf(p) - tabOf(q)) });
  }
  return out.sort((p, q) => (q.active - p.active) || (p.order - q.order));
}
// Plain terminals (shells, anything not an agent) get a face in their space's card too
// (2026-12-12, at the person's request): the program's icon on a round tile, no character.
const shells = () => terminals().filter(t => t.state === "live" && !t.program?.agent && !t.parent).map(t => ({ ...t, shell: true, topic: t.cwd ? `Terminal in ${t.cwd}` : null }));
const FACES_TOP = 14;
const FACES_STRIP_TOP = 18; // the face row's top in the strip (136 px: 18 + the cards' 117): puts the space name tabs' middle at 28.5 px, level with the expand-sidebar button and the tab bar's pills (46 - 35/2); the cards' own padding leaves the bubbles room
const hoverBus = { at: null, waiters: [] };
const setHover = h => { hoverBus.at = h; const w = hoverBus.waiters; hoverBus.waiters = []; w.forEach(r => r()); };
const hoverChanged = () => new Promise(r => hoverBus.waiters.push(r));

// As you scroll the dialogue up, the nameplate's status pill shows the newest of your messages
// above the view (your latest included), in place of the mood line; at the end of the view the
// mood line is back (2026-12-12, at the person's request). The dialogue sets it
// ({ address, text } or null, checkPast); the nameplate, another
// copy of this mod, waits on pastChanged() the way the scene waits on hoverChanged().
const pastBus = { at: null, waiters: [] };
const setPast = p => {
  if (JSON.stringify(p) === JSON.stringify(pastBus.at)) return;
  pastBus.at = p; const w = pastBus.waiters; pastBus.waiters = []; w.forEach(r => r());
};
const pastChanged = () => new Promise(r => pastBus.waiters.push(r));
const DLG_GAP = 20; // the gap between the dialogue's rows (dlg-scroll's gap)
const DLG_VIEW = 3000; // dlg-scroll's fixed height, taller than any box (see dlgTop)

// ---------- the dialogue view (2026-12-12) ----------
// The chat box can show the conversation as a visual novel's dialogue instead of the agent's
// terminal. The layout's stack "vn-view" holds both: "dialogue" (this mod, part "dialogue") and
// "main" (the terminal). The scene picks the child: the dialogue while the person wants it
// (shared "date-sim.view", default "dialogue"; the menu's Terminal/Dialogue word flips it), the
// agent is one the dialogue can talk to and it doesn't need an answer; the terminal otherwise, so
// permission prompts, questions and menus are answered where they live. dialogue.cjs reads the log.
// Which agents it can talk to, and how (paste timing, image paste, fork, rewind, questions), is
// kinds.js; their logs are read by agents/<key>.cjs (2026-12-12: Claude Code and Codex).
const VIEW_KEY = "date-sim.view";
const viewPref = () => shared(VIEW_KEY) === "terminal" ? "terminal" : "dialogue";
// How long the scene waits for the stack to show the child it asked for before asking again. The
// scene also checks this often on a timer, not only when it redraws (see syncView).
const VIEW_RETRY_MS = 900;
// The Model and Effort pickers (tune.js) for this agent, or null for an agent that has none.
const tuneOf = a => a && !a.shell ? tuneSpec(kindOf(a)?.key, a.address) : null;
const talks = a => Boolean(kindOf(a)); // the dialogue can show this agent's conversation
// The dialogue view's copy, for the "sendtest" command (see the scene's nextCommand loop).
const DIALOGUE = { view: null };
// The approval modal (part "approval", 2026-12-14, at the person's request: permission prompts pop
// out, questions stay in the chat). The dialogue's timer fills this and opens or closes the modal;
// the modal draws it. id: "address|since|sig" of the prompt; alive: the modal's last tick (no
// ticks: it was closed, as by Esc); dismissed: prompts closed unanswered, not popped again.
const APPROVAL = { overlay: null, id: null, address: null, name: "", ap: null, pick: null, opened: 0, alive: 0, dismissed: new Set() };
// About as tall as the modal's content (it scrolls past that), from the text's size.
const approvalHeight = ap => {
  const fs = fontPref().size, W = 660 - 40, cs = Math.max(11, fs - 1.5);
  const rows = (text, px, w) => text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length * px * 0.62 / w)), 0);
  const body = ap.body ? Math.min(25, rows(ap.body, cs, W - 24)) * Math.round(cs * 1.6) + 18 : 0;
  const opts = ap.options.reduce((n, o) => n + rows(o.label, fs - 1.5, W - 90) * Math.round((fs - 1.5) * 1.4) + 17, 0);
  const head = 34 + (ap.title ? fs + 6 : 0) + rows(ap.question, fs + 1, W) * Math.round((fs + 1) * 1.6);
  return Math.min(720, Math.max(200, Math.round(head + body + opts + 5 * ap.options.length + 80)));
};
function openApproval(id, address, name, ap) {
  closeApproval();
  Object.assign(APPROVAL, { id, address, name, ap, pick: null, opened: Date.now(), alive: Date.now() });
  APPROVAL.overlay = openOverlay({ mod: "date-sim", kind: "dialog", modal: true, frame: "none", width: 660, height: approvalHeight(ap), props: { part: "approval" } });
}
function closeApproval() {
  if (!APPROVAL.overlay) return;
  const o = APPROVAL.overlay;
  APPROVAL.overlay = null;
  closeOverlay(o);
}
const ENTER_MS = 150; // when the agent's kind doesn't say (kinds.js enterMs)
const SEND_CHECK_MS = 5000;
// A send's delivery (deliverStep): the step timer, the pause between putting the line on the
// clipboard and pasting it (Windows clipboard history and other watchers open the clipboard as it
// changes, and a paste that finds it open pastes nothing), how long a paste has to show in the
// prompt before it's tried again (longer while the agent works and redraws), how many pastes
// before hc send takes over, and how long an Enter has to clear the prompt before a second one.
const DELIVER_TICK_MS = 25;
const CLIP_SETTLE_MS = 60;
const PASTE_SEEN_MS = 450, PASTE_SEEN_WORKING_MS = 1000;
const PASTE_TRIES = 3;
const ENTER_TAKEN_MS = 700;
const squash = s => String(s).replace(/\s+/g, ""); // text as the prompt shows it, wrapped or not
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp)$/i; // copied files Claude Code takes as images
// A pasted image on its way into the agent's prompt (2026-12-13, at the person's request: it
// showed late, with nothing meanwhile). Shared with chat-attach, which shows a spinner tile at
// once, the clipboard's image as soon as clip.exe has saved it, and the agent's own copy once its
// prompt has more [Image #N] than `base`: { terminal, at, base, file }. Given up after PASTE_WAIT_MS.
const PASTE_KEY = "chat-attach.pending";
const DROP_KEY = "date-sim.drop"; // { paths, at }: files dropped on any block of the window (see render)
const DROP_PARTS = new Set(["scene", "faces", "nameplate", "menu", "phone", "dialogue"]);
const PASTE_WAIT_MS = 8000;
const CLIP_EXE = "clip-1.exe"; // .cache/<this>, compiled from clip.cs; bump the number when clip.cs changes
const imageCount = p => (String(p ?? "").match(/\[Image #\d+\]/g) ?? []).length;
// Files that aren't images, attached to the next message (2026-12-13, at the person's request:
// files attach as images do, by paste, copy or drop). chat-attach shows them as tiles with a ×;
// the send adds one "Attached:" line of their quoted paths, which the dialogue shows as 📎 names
// (agents/common.cjs yourText; showFiles here for the bubble). { [terminal]: [path] }.
const FILES_KEY = "chat-attach.files";
const filesOf = address => (shared(FILES_KEY) ?? {})[address] ?? [];
const setFiles = (address, list) => setShared(FILES_KEY, { ...(shared(FILES_KEY) ?? {}), [address]: list });
const fileName = f => String(f).split(/[\\/]/).pop();
const showFiles = s => String(s).replace(/(^|\n)Attached: ((?:"[^"]+"(?:, )?)+)\s*$/, (_m, pre, list) =>
  `${pre}${[...list.matchAll(/"([^"]+)"/g)].map(m => `📎 ${fileName(m[1])}`).join("  ")}`).trim();
// Your line as sent and as the log gives it back (the log puts a 🖼 per image before it).
const looseText = s => squash(String(s ?? "").replace(/🖼/gu, ""));
// Code in a reply: each fenced block is drawn by a read-only Editor (Herdr's monospace font,
// syntax colours) in a dark box, not by the Markdown view, which draws it small and uncoloured.
const CODE_LANG = { javascript: "js", typescript: "js", ts: "js", tsx: "js", jsx: "js", mjs: "js", cjs: "js", node: "js",
  python: "py", py3: "py", rust: "rs", shell: "bash", sh: "bash", zsh: "bash", console: "bash", yml: "yaml", toml: "yaml",
  jsonc: "json", json5: "json", markdown: "md", "c++": "cpp", csharp: "cs", "c#": "cs", golang: "go", xml: "html", svelte: "html", vue: "html" };
// A PowerShell block also gets "▶ run" beside "copy": a new PowerShell window opens in the agent's
// folder, runs the block, and stays open (-NoExit) to show the output. The block goes over as
// -EncodedCommand, base64 of UTF-16LE, so no quoting can break it.
const RUNNABLE = new Set(["powershell", "pwsh", "ps1", "ps"]);
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function encodedCommand(code) {
  const b = [];
  for (let i = 0; i < code.length; i++) { const u = code.charCodeAt(i); b.push(u & 255, u >> 8); }
  let s = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < b.length ? B64[n & 63] : "=");
  }
  return s;
}
// "admin" runs it the same way in an elevated window (-Verb RunAs, so Windows asks first). An elevated
// Start-Process ignores -WorkingDirectory, so the block itself starts with a Set-Location.
async function runInPowerShell(code, cwd, admin = false) {
  const q = s => `'${s.replace(/'/g, "''")}'`;
  // The agent's folder may since have been renamed or deleted; Start-Process refuses one that is gone,
  // so the window opens in the home folder instead.
  const where = `$w = ${q(cwd || "")}; if (-not $w -or -not (Test-Path -LiteralPath $w -PathType Container)) { $w = $HOME }; `;
  const body = admin ? `${where}Set-Location -LiteralPath $w\n${code}` : code;
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
    `${where}Start-Process powershell.exe${admin ? " -Verb RunAs" : ""} -WorkingDirectory $w -ArgumentList '-NoExit','-NoProfile','-EncodedCommand','${encodedCommand(body)}'`])
    .catch(e => ({ code: -1, stderr: String(e?.message ?? e) }));
  const err = r.stderr || r.stdout || "";
  // Saying no to the UAC prompt is a choice, not a failure.
  if (r.code !== 0 && !(admin && /cancel/i.test(err))) notify({ title: "Couldn't open PowerShell", body: err.slice(0, 200), level: "error" });
}
const CODE_SYNTAX = { keyword: "#ff8fc8", string: "#b8f2c8", comment: "#b99ab0", function: "#8fd3ff", type: "#ffd27a",
  number: "#ffb38a", constant: "#ffb38a", boolean: "#ffb38a", variable: "#fff7fb", operator: "#ffd6ea",
  punctuation: "#e8c6d8", "string.escape": "#ffe08a" };
// Splits Markdown into text and fenced code: [{ md } | { code, lang }].
const splitCode = text => {
  const out = [], lines = String(text).split("\n");
  let md = [], code = null;
  for (const l of lines) {
    const fence = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/.exec(l);
    if (!code && fence) { if (md.length) out.push({ md: md.join("\n") }); md = []; code = { fence: fence[1], lang: fence[2].toLowerCase(), lines: [], indent: l.match(/^\s*/)[0].length }; continue; }
    if (code && fence && fence[1][0] === code.fence[0] && fence[1].length >= code.fence.length && !fence[2]) {
      out.push({ code: code.lines.map(x => x.slice(Math.min(code.indent, x.match(/^\s*/)[0].length))).join("\n"), lang: code.lang });
      code = null; continue;
    }
    (code ? code.lines : md).push(l);
  }
  if (code) out.push({ code: code.lines.join("\n"), lang: code.lang });
  if (md.length) out.push({ md: md.join("\n") });
  return out;
};

// Right-click menus in the dialogue (the "ctx" popup) and quotes waiting to go with the next send.
const QUOTE_KEY = "date-sim.quotes";
// What's typed in the dialogue's text box and not sent yet, per agent (2026-12-12, at the
// person's request): saving a mod file reloads the mod, which made a new, empty text box and lost
// the draft. The dialogue saves it here as you type ({ address: text }, as JSON) and puts each
// agent's back when you're on it again (see swapDraft).
const DRAFT_KEY = "date-sim.draft";
const drafts = () => { try { const d = JSON.parse(shared(DRAFT_KEY)); return d && typeof d === "object" && !Array.isArray(d) ? d : {}; } catch { return {}; } };
const setDraft = (address, text) => {
  if (!address) return;
  const live = new Set(appAgents().map(x => x.address));
  const d = Object.fromEntries(Object.entries(drafts()).filter(([k, v]) => k !== address && v && live.has(k)));
  if (text) d[address] = text;
  setShared(DRAFT_KEY, JSON.stringify(d));
};
// The quotes waiting above the text box, per agent (2026-12-12, at the person's request, like
// the drafts): { address: ["text", …] }, as JSON. A gone agent's quotes go on the next change.
const allQuotes = () => { try { const d = JSON.parse(shared(QUOTE_KEY)); return d && typeof d === "object" && !Array.isArray(d) ? d : {}; } catch { return {}; } };
const quotes = address => { const q = address ? allQuotes()[address] : null; return Array.isArray(q) ? q : []; };
const setQuotes = (address, q) => {
  if (!address) return;
  const live = new Set(appAgents().map(x => x.address));
  const d = Object.fromEntries(Object.entries(allQuotes()).filter(([k, v]) => k !== address && Array.isArray(v) && v.length && live.has(k)));
  if (q.length) d[address] = q;
  setShared(QUOTE_KEY, JSON.stringify(d));
};
const quoteMd = text => String(text).trim().split("\n").map(l => `> ${l}`).join("\n");
// The links in a message: Markdown links and bare http(s) addresses, at most four.
const linksIn = md => {
  const found = [...String(md).matchAll(/\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)<>\]"'`]+)/g)].map(m => (m[1] ?? m[2]).replace(/[.,;:!?]+$/, ""));
  return [...new Set(found)].slice(0, 4);
};
// Splits Markdown into plain parts and block quotes: [{ md } | { quote }], the quote without its "> ".
// Quotes are drawn by the dialogue (bar, tint, readable colour): the Markdown view's own are faint.
const splitQuote = md => {
  const out = [];
  for (const l of String(md).split("\n")) {
    const q = /^\s{0,3}>\s?(.*)$/.exec(l), last = out[out.length - 1];
    if (q) { if (last?.quote !== undefined) last.quote += `\n${q[1]}`; else out.push({ quote: q[1] }); }
    else if (last?.md !== undefined) last.md += `\n${l}`;
    else out.push({ md: l });
  }
  return out.filter(p => (p.md ?? p.quote).trim());
};
// Splits Markdown into blocks a right-click can pick: paragraphs (split at blank lines) and
// list items (each its own, with its indented lines). li: it's a list item.
const LIST_ITEM = /^\s{0,3}([-*+]|\d+[.)])\s+/;
const blocksOf = md => {
  const out = [];
  let cur = null;
  for (const l of String(md).split("\n")) {
    if (!l.trim()) { cur = null; continue; }
    const li = LIST_ITEM.test(l);
    if (li || !cur) { cur = { md: l, li }; out.push(cur); } else cur.md += `\n${l}`;
  }
  return out;
};
// Opens a menu at the pointer; items: [{ label, act, arg }] (acts: see ctxMenu()).
const openCtx = items => openOverlay({ mod: "date-sim", kind: "popup", width: 250, height: 14 + items.length * 32, props: { part: "ctx", items } });

// The chat box's colours: one hue (and a dark "Midnight" style) gives every shade, so they stay
// in harmony. Picked in the "Aa Text" popup, kept in shared PALETTE_KEY. The box and the panel
// card are layout blocks: applyBoxColors() writes their background and border into the layout.
const PALETTE_KEY = "date-sim.palette";
const PAL_PRESETS = [
  { name: "Sakura", h: 327 }, { name: "Cherry", h: 350 }, { name: "Peach", h: 18 }, { name: "Lemon", h: 45 },
  { name: "Mint", h: 158 }, { name: "Sky", h: 205 }, { name: "Lavender", h: 268 }, { name: "Midnight", h: 290, dark: true },
];
const hsl = (h, s, l, alpha = "") => {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, "0");
  return `#${f(0)}${f(8)}${f(4)}${alpha}`;
};
const palPref = () => {
  let v = {};
  try { const r = shared(PALETTE_KEY); v = typeof r === "string" ? JSON.parse(r) : {}; } catch { /* defaults */ }
  return { h: Number.isFinite(v.h) ? ((Math.round(v.h) % 360) + 360) % 360 : 327, dark: Boolean(v.dark) };
};
const palette = (p = palPref()) => {
  const h = p.h, d = p.dark;
  return {
    box: d ? hsl(h, 30, 17, "f2") : hsl(h, 44, 46, "f2"),
    border: d ? hsl(h, 60, 72) : hsl(h, 100, 92),
    input: d ? hsl(h, 32, 25) : hsl(h, 50, 37),
    accent: hsl(h, 70, 60), accentHover: hsl(h, 100, 72),
    text: hsl(h, 100, 98.5), soft: hsl(h, 100, 96), dim: hsl(h, 100, 92),
    bubble: hsl(h, 100, 98.5), bubbleBorder: hsl(h, 82, 82), bubbleText: hsl(h, 52, 48),
    quoteText: hsl(h, 48, 30), quoteTint: hsl(h, 100, 94), herTint: hsl(h, 46, 12, "5c"),
    code: hsl(h, 45, 10), codeHead: hsl(h, 40, 16), codeLabel: hsl(h, 100, 85),
  };
};
const findById = (n, id) => n?.id === id ? n : (n?.children ?? []).map(c => findById(c, id)).find(Boolean);
// Writes the palette's box colours into the layout's "box" block (when they differ). Not "panel-card" since
// 2026-12-12: the side panel is the cream dialogue-box card (sweet-card.js in its mods), like the sidebar.
// Through the CLI as JSON text: run("layout.set") refuses a tree nested more than 16 levels deep.
const applyBoxColors = (pal, cx) => {
  const t = layout();
  let changed = false;
  for (const id of ["box"]) {
    const n = findById(t, id);
    if (!n) continue;
    if (n.background !== pal.box) { n.background = pal.box; changed = true; }
    if (n.border?.color !== pal.border) { n.border = { ...(n.border ?? { width: 3 }), color: pal.border }; changed = true; }
  }
  if (changed) cx.spawn(async () => {
    const r = await exec("herdr-app", ["do", "layout.set", JSON.stringify({ layout: t })], { timeout: 20000 }).catch(e => ({ code: -1, stderr: String(e?.message ?? e) }));
    if (r.code !== 0) notify({ title: "Couldn't recolour the chat box", body: (r.stderr || r.stdout || "").slice(0, 200), level: "error" });
  });
};
const setPalette = (p, cx) => { setShared(PALETTE_KEY, JSON.stringify(p)); applyBoxColors(palette(p), cx); };

// The dialogue's text: { family ("" = Herdr's UI font), size (px) }, picked in the "Aa Text" popup.
// Default (nothing picked yet): Departure Mono 14 px, shipped in fonts/ with its OFL license, so
// it works where it isn't installed (2026-12-14, at the person's request).
const FONT_KEY = "date-sim.font";
const DEFAULT_FONT = { family: "Departure Mono", size: 14 };
const FONT_SIZES = [12, 13, 14, 15, 16, 17, 18, 20, 22, 24];
const fontPref = () => {
  let v = {};
  try { const r = shared(FONT_KEY); v = typeof r === "string" ? JSON.parse(r) : {}; } catch { /* defaults */ }
  return { family: typeof v.family === "string" ? v.family : DEFAULT_FONT.family, size: FONT_SIZES.includes(v.size) ? v.size : DEFAULT_FONT.size };
};
const setFontPref = change => setShared(FONT_KEY, JSON.stringify({ ...fontPref(), ...change }));
// Shown first in the picker when installed: easy to read at length, a few with some charm.
const FONT_PICKS = ["Departure Mono", "Segoe UI", "Georgia", "Palatino Linotype", "Trebuchet MS", "Verdana", "Candara", "Corbel", "Comic Sans MS", "Segoe Print", "Cascadia Code"];
// Set when the scene shows the dialogue again: the typing field then takes the keyboard back
// from the hidden terminal (module scope is shared by the mod's copies).
const dialogueFocus = { wanted: false };

// ---------- the flip phone (2026-12-12) ----------
// A phone in the bottom-right corner (the layout's "phone" block, in "box-right"). When an agent
// finishes a reply or needs an answer, a dialogue box pops out of it for POP_MS; the phone keeps
// a badge with how many agents have news. Clicking it flips it open to that list. An agent has
// news while Herdr's status is "done" (a reply not seen yet) or "blocked" (needs you): seeing its
// chat makes it "idle", which takes it off the list.
// Herdr turns a "done" agent "idle" only when its terminal is on screen, and the dialogue view
// hides the terminal, so a reply read there stays "done". The mod keeps its own record: the
// dialogue notes each agent's news it shows (status and when that status began), and the phone
// and the faces treat a noted reply as read. A new reply changes `since`, so it is news again.
const SEEN_KEY = "date-sim.seen";
const seenAll = () => { try { const v = shared(SEEN_KEY); return typeof v === "string" ? JSON.parse(v) : {}; } catch { return {}; } };
const newsMark = x => `${x.status}|${x.since ?? ""}|${x.turn ?? ""}`;
const isSeen = x => seenAll()[x.address] === newsMark(x);
const markSeen = x => { if (!isSeen(x)) setShared(SEEN_KEY, JSON.stringify({ ...seenAll(), [x.address]: newsMark(x) })); };
const unseenNews = x => (x.status === "done" || x.status === "blocked") && !isSeen(x);

const POP_MS = 7000, POP_IN = 260, POP_OUT = 450;
const PINK = "#ffbde1", PLUM = "#a83a78", INK = "#5a3a52";
// A reply's first words, plain: no Markdown marks, one line, at most n characters.
const plain = (text, n = 150) => {
  const t = String(text ?? "").replace(/```[\s\S]*?```/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>|]/g, "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

const BOX_MAX = 1180; // the chat box's widest, px at zoom 1 (box-col's max in the layout)
// Layout option "box_size" = "wide" (Settings > Look > Chat box): the layout makes the box shorter
// (scene weight) and lifts box-col's max to BOX_WIDE_MAX; the box then fills the room but for
// the phone's room (PHONE_ROOM, its pops are 200 px + margin) on its right and a gap as wide as
// the one between it and the phone on its left (2026-12-12: the person found them uneven), and
// is centred again once the room is wide enough.
const BOX_WIDE_MAX = 1500, PHONE_ROOM = 230;
// The phone's own width in the right spacer: 84 px, and 18 px from the window's edge (see phone()).
const PHONE_SPACE = 84 + 18;
const findNode = (node, id) => {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const found = findNode(child, id); if (found) return found; }
  return null;
};

// Tall chat (2026-12-12, at the person's request): the button left of the name tag (and palette
// "Sweetheart: Expand or shrink chat") grows the chat box up to just under the face cards; again
// puts it back. The scene's size can't be clicked (the "Chat box" layout option sets it, and
// Herdr rejects a resize of a field an option sets), so it weights the chat box's row,
// "box-row", TALL_WEIGHT to the scene's ~1: the scene keeps a few px. The row's size before is
// kept in shared TALL_KEY (JSON text), so it survives a restart. Tall or not is read from the layout.
const TALL_KEY = "date-sim.tall", TALL_WEIGHT = 200;
const isTall = () => (findNode(layout(), "box-row")?.size?.weight ?? 1) >= TALL_WEIGHT / 2;
// Closes an agent's session, as chat-side's × does (closeAgents in its agents.js; mods can't
// import each other's code): its pane closes, or its tab when that pane is alone there, and a
// space that would lose its last tab gets a plain terminal tab first, so a space never closes.
function closeAgent(address) {
  let a = appAgents().find(x => x.address === address);
  if (!a) { // a plain terminal (shell face): its pane says where it is
    const p = panes().find(x => x.terminal === address);
    if (!p) { if (terminals().some(t => t.address === address)) run("terminal.kill", { terminal: address }); return; }
    a = { pane: p.pane, tab: p.tab, space: spaces().find(s => (s.tabs ?? []).some(t => t.id === p.tab))?.id };
  }
  const all = panes();
  if (!a.pane || !all.some(p => p.pane === a.pane)) { run("terminal.kill", { terminal: address }); return; }
  const space = spaces().find(s => s.id === a.space);
  const tabsLeft = (space?.tabs ?? []).filter(tab => all.some(p => p.tab === tab.id && p.pane !== a.pane)).length;
  if (space && tabsLeft === 0) run("tab.new", { space: a.space, focus: false });
  const alone = all.filter(p => p.tab === a.tab).every(p => p.pane === a.pane);
  if (alone) run("tab.close", { id: a.tab, confirmed: true });
  else run("pane.close", { pane: a.pane });
}
// ---------- New agent: the face cards' "+" ----------
// Left click starts the layout option new_agent's agent ("New agent" in Settings > Look) in that
// card's space; right click (or new_agent "menu", "Ask each time") opens new-menu as before.
// The agents' commands come from new-menu's cache of knownAgents() (shared "new-menu.agents",
// machine -> list, "" for this one), which the scene refreshes at start (syncAgentOption).
const KNOWN_AGENTS = "new-menu.agents";
const knownOn = machine => { const v = shared(KNOWN_AGENTS); return ((typeof v === "string" ? JSON.parse(v) : v) ?? {})[machine ?? ""] ?? []; };
const defaultAgentKey = () => layoutOptions().new_agent ?? "claude";
const openNewMenu = sp => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512, props: { space: sp?.id } });
function startDefaultAgent(sp) {
  const key = defaultAgentKey();
  if (key === "menu") return openNewMenu(sp);
  const space = sp ?? spaces().find(s => s.active);
  const agent = knownOn(space?.machine).find(a => a.key === key);
  if (!agent?.installed) {
    notify({ title: "Can't start the default agent", body: `${agent?.name ?? key} isn't installed${space?.machine ? ` on ${space.machine}` : ""}. Pick one here, or change New agent in Settings > Look.`, level: "warning" });
    return openNewMenu(sp);
  }
  // Claude Code starts on the theme's default model and effort, if set (tune.js).
  run("tab.new", { space: space?.id, argv: key === "claude" ? [...agent.run, ...tuneArgs()] : agent.run });
}
// Asks which agents are installed here, refreshes new-menu's cache, and writes them as the
// choices of the layout option new_agent (agent-option.cjs), plus "Ask each time".
async function syncAgentOption() {
  const list = await knownAgents({});
  const all = shared(KNOWN_AGENTS);
  setShared(KNOWN_AGENTS, { ...((typeof all === "string" ? JSON.parse(all) : all) ?? {}), "": list });
  const installed = list.filter(a => a.installed).slice(0, 5);
  if (!installed.length) return;
  const choices = [...installed.map(a => ({ value: a.key, label: a.name })), { value: "menu", label: "Ask each time" }];
  const fallback = installed.some(a => a.key === "claude") ? "claude" : installed[0].key;
  await exec("node", [`${appHome()}/mods/date-sim/agent-option.cjs`, `${appHome()}/layouts/sweetheart.json`, JSON.stringify(choices), fallback], { timeout: 20000 });
}

const CLOSE_CONFIRM_MS = 4000; // the nameplate's Close asks once; a second click within this closes

function toggleTall() {
  const row = findNode(layout(), "box-row");
  if (!row) return;
  if (isTall()) {
    let was = null;
    try { was = JSON.parse(shared(TALL_KEY) ?? "null"); } catch { /* use the default */ }
    const weight = typeof was?.weight === "number" && was.weight < TALL_WEIGHT / 2 ? was.weight : 1;
    run("layout.resize", { id: "box-row", weight });
  } else {
    setShared(TALL_KEY, JSON.stringify(row.size ?? { weight: 1 }));
    run("layout.resize", { id: "box-row", weight: TALL_WEIGHT });
  }
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;

const openManager = () => openOverlay({ mod: "date-sim", kind: "dialog", width: 760, height: 600, props: { part: "manager" } });

let homeDir = null;
async function home() {
  if (!homeDir) homeDir = (await exec("powershell", ["-NoProfile", "-Command", "[Console]::Out.Write($HOME)"])).stdout.trim();
  return homeDir;
}

// Copies an image into .cast/images and returns the path image() loads it by.
async function importImage(src) {
  const ext = (src.match(IMAGE_EXT)?.[1] ?? "png").toLowerCase();
  const name = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}.${ext}`;
  const dir = `${await home()}\\.config\\herdr-app\\mods\\date-sim\\.cast\\images`;
  const q = s => `'${s.replace(/'/g, "''")}'`;
  const r = await exec("powershell", ["-NoProfile", "-Command", `New-Item -ItemType Directory -Force ${q(dir)} | Out-Null; Copy-Item -LiteralPath ${q(src)} -Destination ${q(dir + "\\" + name)}`]);
  if (r.code !== 0) throw new Error(r.stderr || "Couldn't copy the image");
  return `mods/date-sim/.cast/images/${name}`;
}
// Pictures a line names (a Markdown image, or a Windows path to an image file, bare or in
// backticks) are shown under it in the dialogue. image() loads only files under herdr-app, so
// each is copied into .cache/inline first, with its size read for the frame (added 2026-12-12).
// Codex names pictures relative to its folder (2026-12-14: "![Map](./Design/Switchyard.png)",
// and a Markdown link to the same file), so a Markdown image or link target, or a backticked path
// with a folder in it, may be relative: it's taken against the agent's folder (cwd). "/D:/x.png"
// and "file:///D:/x.png" are read as D:\x.png. A bare file name ("card.png") is left alone.
const INLINE_IMG = /!?\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)|`([^`\s][^`]*?\.(?:png|jpe?g|gif|webp|svg|bmp))`|(?<![\w`])([A-Za-z]:[\\/][^\s`"'<>|*?()]+?\.(?:png|jpe?g|gif|webp|svg|bmp))(?![\w])/gi;
const inlineImgs = new Map(); // source path -> { src, w, h } once copied; { loading } or { bad } before
// A picture's path as named in a reply, made a full Windows path (against cwd when relative), or null.
function imagePath(raw, cwd, relOk) {
  let p = String(raw ?? "").trim().replace(/^file:\/\/\/?/i, "").replace(/#.*$/, "");
  try { p = decodeURI(p); } catch { /* as written */ }
  if (/^\/[A-Za-z]:[\\/]/.test(p)) p = p.slice(1);
  if (!IMAGE_EXT.test(p) || /^[a-z][a-z0-9+.-]+:\/\//i.test(p)) return null;
  if (!/^[A-Za-z]:[\\/]/.test(p)) {
    if (!relOk || !cwd || /^[\\/~]/.test(p)) return null;
    p = `${String(cwd).replace(/[\\/]+$/, "")}\\${p}`;
  }
  const parts = [];
  for (const s of p.replace(/\//g, "\\").split("\\")) {
    if (s === "" || s === ".") continue;
    if (s === "..") { if (parts.length > 1) parts.pop(); continue; }
    parts.push(s);
  }
  return parts.length > 1 ? parts.join("\\") : null;
}
function imagesIn(text, cwd) {
  const out = [];
  for (const m of String(text ?? "").matchAll(INLINE_IMG)) {
    const md = m[1] ?? m[2], tick = m[3];
    // Relative: a Markdown target, or a backticked path that names a folder.
    const p = imagePath(md ?? tick ?? m[4], cwd, md !== undefined || (tick !== undefined && /[\\/]/.test(tick)));
    if (p && !out.some(q => q.toLowerCase() === p.toLowerCase())) out.push(p);
  }
  return out;
}
function loadInline(path, cx) {
  if (inlineImgs.has(path)) return inlineImgs.get(path);
  inlineImgs.set(path, { loading: true });
  cx.spawn(async cx => {
    try {
      inlineImgs.set(path, await copyForView(path));
    } catch { inlineImgs.set(path, { bad: true }); }
    cx.notify();
  });
  return inlineImgs.get(path);
}
// The pictures under a line: each fitted in maxW x maxH, its aspect kept; a click opens the file.
function inlineImages(text, id, maxW, cx, cwd) {
  return imagesIn(text, cwd).map((p, k) => {
    const im = loadInline(p, cx);
    if (!im.src) return im.bad ? div() : div().text_size(11).text_color("#ffd3e6").opacity(0.7).child(`♥ loading ${p.split(/[\\/]/).pop()}…`);
    const s = Math.min(1, maxW / im.w, 380 / im.h), w = Math.round(im.w * s), h = Math.round(im.h * s);
    return div().id(`${id}-img${k}`).mt(6).w(w).h(h).flex_none().rounded(10).overflow_hidden().border_2().border_color("#ffd6ea").cursor_pointer()
      .on_click(() => openLightbox(im, p))
      .child(image(im.src).size_full());
  });
}
const baseName = p => p.split(/[\\/]/).pop().replace(IMAGE_EXT, "").replace(/[-_]+/g, " ").replace(/^./, c => c.toUpperCase());

const heartRow = (n, color, size = 12) => h_flex().gap(1).text_size(size).children([0, 1, 2, 3, 4].map(i => div().text_color(i < n ? color : "#ffffff30").child("♥")));

// A round crop of the character's face: a folder character's icon (of the given look) whole,
// else the art's upper middle, where the face is. Without an icon, the card's middle.
function face(c, size, ring, look) {
  const v = look ?? c.variants?.[0];
  const ring_ = div().w(size).h(size).flex_none().rounded_full().overflow_hidden().border_2().border_color(ring).bg("#3a2340");
  if (v?.icon) return ring_.child(image(v.icon).size_full());
  if (v?.stage) { const w = size * 16 / 9; return ring_.child(div().w(w).h(size).ml(-(w - size) / 2).child(image(v.stage).size_full())); }
  return ring_.child(div().w(size * 2).h(size * 3).ml(-size / 2).mt(-size * 0.72).child(image(c.image).size_full()));
}

export default class DateSim extends View {
  init(_props, cx) {
    this.part = props()?.part ?? "scene";
    this.last = null; // the agent shown last
    this.inputs = new Map(); // manager: character id -> InputState
    this.busy = false;
    this.bgWanted = null; // the background the scene last asked layout.set for
    this.hovered = null; // scene: the agent whose face the pointer is on (its topic shows)
    this.chipW = {}; // scene: each face chip's width, to place the topic card under it
    this.groupW = {}; // scene: each space card's width, likewise
    if (this.part === "manager") this.syncInputs();
    if (this.part === "dialogue" && !checking()) this.initDialogue(cx);
    if (this.part === "nameplate" && !checking()) cx.spawn(async cx => { for (;;) { await pastChanged(); cx.notify(); } });
    if (this.part === "scene" && !checking()) cx.spawn(async () => { try { await syncAgentOption(); } catch {} });
    // The nameplate's Close button: { address, until } while it waits for its second click. Timers
    // started from a click may never run, so this init-made one puts the button back.
    this.closing = null;
    if (this.part === "nameplate" && !checking()) cx.timer.every(500, cx => {
      if (this.closing && Date.now() > this.closing.until) { this.closing = null; cx.notify(); }
    });
    if (this.part === "phone") this.initPhone(cx);
    // The approval modal ticks while open (see APPROVAL.alive) and redraws for "didn't go through".
    if (this.part === "approval" && !checking()) cx.timer.every(300, cx => {
      APPROVAL.alive = Date.now();
      const late = Boolean(APPROVAL.pick?.sent && Date.now() - APPROVAL.pick.sent > 6000);
      const seen = `${APPROVAL.ap?.sig}|${late}`;
      if (seen !== this.apSeen) { this.apSeen = seen; cx.notify(); }
    });
    // The bottom bar's Model and Effort buttons (tune.js): read the shown agent's screen for them
    // now and then, so they follow changes made in the terminal too.
    if (this.part === "menu" && !checking()) cx.timer.every(6000, cx => this.scanShown(cx, true));
    if (this.part === "tune") { this.tuneBusy = null; if (!checking()) cx.spawn(async cx => { await loadCodexModels(); cx.notify(); }); }
    if (this.part === "fonts") {
      this.fontSearch = InputState.new({ placeholder: "Search fonts…" });
      this.fontSearch.on("change", (_e, cx) => cx.notify());
      this.hue = SliderState.new({ min: 0, max: 359, step: 1, value: palPref().h });
      this.hue.on("change", (v, cx) => { this.hueNow = Number(v); cx.notify(); });
      this.hue.on("release", (v, cx) => setPalette({ h: Number(v), dark: palPref().dark }, cx));
    }
    if (this.part === "scene" && !checking()) {
      // The cast folder is read again at start, so pictures added since then show up.
      cx.spawn(async cx => { await this.rescan(false); cx.notify(); });
      // The view is put right even when nothing redraws the scene (see VIEW_RETRY_MS).
      // So is the chat box's centring, which a late resize can undo without redrawing the scene.
      cx.timer.every(VIEW_RETRY_MS, cx => { try { this.syncView(this.current().a, cx); this.centerBox(); } catch { /* next tick */ } });
      // "date-sim.cast" opens the manager; "date-sim.rescan" reads the cast folder again;
      // "date-sim.look-<mood>" puts the agent on screen on that look ("date-sim.look-" the plain one).
      cx.spawn(async cx => {
        for (;;) {
          const c = await nextCommand();
          if (c === "cast") openManager();
          if (c === "rescan") { await this.rescan(true); cx.notify(); }
          if (c === "tall") toggleTall();
          if (c === "view") setShared(VIEW_KEY, viewPref() === "terminal" ? "dialogue" : "terminal"); // as the menu's Terminal/Dialogue word
          if (typeof c === "string" && c.startsWith("look-")) {
            const { a } = this.current();
            if (a && !setLook(a, c.slice(5))) notify({ title: "No such look", body: `${characterFor(a.address)?.name ?? "This character"} has no "${c.slice(5)}" look.`, level: "warning" });
            cx.notify();
          }
          // Debugging: sends a marked line through the dialogue's own send (see send-debug.json).
          if (c === "sendtest") DIALOGUE.view?.sendText("(dialogue send test from Claude, please ignore)", cx, "sendtest");
          // Debugging: the dialogue's scroll numbers, in .cast/scroll-debug.json (see dlgTop).
          if (c === "scrollinfo" && DIALOGUE.view) {
            const v = DIALOGUE.view, s = v.scroll, path = `${appHome()}/mods/date-sim/.cast/scroll-debug.json`;
            const info = { offset: s.offset().y, content: s.content_size().height, viewport: s.viewport_size().height,
              visH: v.visH, vMin: v.vMin, topPad: v.topPad, pin: v.pin, atBottom: v.atBottom(), rows: v.kidH.length,
              agent: v.linesFor, lines: v.lines.length, past: pastBus.at, sending: v.sending.map(p => ({ agent: p.agent, text: p.text.slice(0, 60), at: p.at, failed: p.failed })) };
            const old = await readTextFile(path).catch(() => null);
            await writeTextFile(path, JSON.stringify(info, null, 1), old).catch(() => {});
          }
        }
      });
      cx.spawn(async cx => { for (;;) { await hoverChanged(); cx.notify(); } });
    }
  }

  // ---------- lightbox: a dialogue picture, large, to zoom and pan (added 2026-12-12) ----------
  // Opened by a click on a picture in the dialogue (props: src, w, h, path). z is the zoom over
  // "fit" (1 = the whole picture fits), ox/oy the picture's centre off the box's centre, in px.
  // Wheel zooms around the pointer, drag pans, double-click toggles fit and 1:1, Esc closes.
  lightbox(cx) {
    const lb = (this.lb ??= { z: 1, ox: 0, oy: 0, W: 0, H: 0, drag: null });
    // Given only a path (chat-menu's "View picture"), it copies the picture first.
    const given = props();
    if (!given.src && !lb.im) {
      if (!lb.loading && !checking()) {
        lb.loading = true;
        cx.spawn(async cx => {
          try { lb.im = await copyForView(given.path); } catch (e) { lb.err = String(e?.message ?? e); }
          cx.notify();
        });
      }
      return div().size_full().rounded(16).bg("#1a0c16f2").border_3().border_color("#ffd6ea").flex().items_center().justify_center()
        .text_size(14).text_color("#ffd3e6").child(lb.err ? `Couldn't show the picture: ${lb.err}` : "♥ opening…");
    }
    const pr = given.src ? given : { ...given, ...lb.im };
    const zoom = Number(settings().zoom) || 1;
    const W = lb.W || 1200, H = lb.H || 800, room = 64; // room: the toolbar's band at the bottom
    const fit = Math.min(3, (W - 48) / pr.w, (H - room - 32) / pr.h); // opens filling the box (small ones up to 3x)
    const one = 1 / fit; // the z at which the picture shows at its own size
    const dw = pr.w * fit * lb.z, dh = pr.h * fit * lb.z;
    const setZ = (z, px = W / 2, py = (H - room) / 2) => {
      z = Math.max(0.2, Math.min(Math.max(8, one * 4), z));
      const k = z / lb.z, cx0 = W / 2, cy0 = (H - room) / 2;
      lb.ox = (px - cx0) - ((px - cx0) - lb.ox) * k;
      lb.oy = (py - cy0) - ((py - cy0) - lb.oy) * k;
      lb.z = z;
      if (z <= 1) { lb.ox = 0; lb.oy = 0; }
    };
    const local = e => ({ x: (e.local_position ?? e.position).x / zoom, y: (e.local_position ?? e.position).y / zoom });
    const btn = (id, label, act) => div().id(id).h(32).min_w(36).px(12).flex().items_center().justify_center().rounded(16).cursor_pointer()
      .bg("#fff5fa").border_2().border_color("#f7a8cb").text_size(13).font_semibold().text_color("#d94b91")
      .hover(s => s.bg("#ffffff")).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { act(); cx.notify(); }).child(label);
    const pct = Math.round(lb.z * fit * 100);
    return div().id("lightbox").relative().size_full().rounded(16).overflow_hidden().bg("#1a0c16f2")
      .border_3().border_color("#ffd6ea")
      .on_size_change((size, cx) => {
        const w = size.width / zoom, h = size.height / zoom;
        if (Math.abs(w - lb.W) > 1 || Math.abs(h - lb.H) > 1) { lb.W = w; lb.H = h; cx.notify(); }
      })
      .on_scroll_wheel((e, cx) => {
        const dy = e.delta_lines ? e.delta_lines.y * 40 : e.delta.y;
        if (!dy) return;
        const p = local(e);
        setZ(lb.z * Math.pow(1.0018, dy), p.x, p.y);
        cx.notify();
      })
      .on_mouse_down("left", (e, cx) => {
        const p = local(e);
        if (e.click_count >= 2) { setZ(Math.abs(lb.z - 1) < 0.01 ? one : 1, p.x, p.y); lb.drag = null; cx.notify(); return; }
        lb.drag = { x: p.x, y: p.y, ox: lb.ox, oy: lb.oy };
      })
      .on_mouse_move((e, cx) => {
        if (!lb.drag || e.pressed_button !== "left") { lb.drag = null; return; }
        const p = local(e);
        lb.ox = lb.drag.ox + p.x - lb.drag.x; lb.oy = lb.drag.oy + p.y - lb.drag.y;
        cx.notify();
      })
      .on_mouse_up("left", () => { lb.drag = null; })
      .child(div().absolute().left(Math.round(W / 2 - dw / 2 + lb.ox)).top(Math.round((H - room) / 2 - dh / 2 + lb.oy))
        .w(Math.round(dw)).h(Math.round(dh)).when(lb.z > 1, el => lb.drag ? el.cursor_grabbing() : el.cursor_grab()).child(image(pr.src).size_full()))
      .child(h_flex().absolute().left(0).right(0).bottom(0).h(room).px(16).gap(8).items_center().justify_center().bg("#2a1424e6")
        .child(div().flex_1().truncate().text_size(12).text_color("#f2d3e3").child(`${String(pr.path).split(/[\\/]/).pop()} · ${pr.w}×${pr.h}`))
        .child(btn("lb-out", "−", () => setZ(lb.z / 1.25)))
        .child(div().w(56).text_center().text_size(12.5).font_semibold().text_color("#ffffff").child(`${pct}%`))
        .child(btn("lb-in", "+", () => setZ(lb.z * 1.25)))
        .child(btn("lb-fit", "Fit", () => setZ(1)))
        .child(btn("lb-one", "1:1", () => setZ(one)))
        .child(btn("lb-open", "Open ↗", () => exec("explorer", [String(pr.path).replace(/\//g, "\\")])))
        .child(div().flex_1())
        .child(btn("lb-close", "✕", () => closeOverlay(pr.overlay))));
  }

  // Reads the cast folder in .cast/folder.txt again, if there is one (the shipped cast before one is chosen).
  async rescan(loud) {
    const folder = await castFolder();
    if (!folder) { if (loud) notify({ title: "No cast folder", body: "Choose one in Cast > Load folder…", level: "info" }); return; }
    try {
      const warnings = await loadFolder(folder);
      if (warnings.length) notify({ title: "Some cast pictures were skipped", body: warnings.join("\n"), level: "warning" });
      else if (loud) notify({ title: "Cast folder read", body: folder, level: "info" });
    } catch (e) {
      // The shipped cast (the default) may be left out of a copy of this mod: the built-in five stay, quietly.
      if (!loud && folder === shippedFolder()) return;
      notify({ title: "Couldn't read the cast folder", body: String(e?.message ?? e), level: "error" });
    }
  }

  // Files dropped anywhere in Sweetheart's window attach to the active agent's chat (2026-12-13,
  // at the person's request). Every block of the window passes them on as shared DROP_KEY (here:
  // the room, faces, nameplate, menu, phone and dialogue; the other mods do the same with the
  // sweet prop); the dialogue picks them up (initDialogue). Not the overlays: the cast manager
  // takes drops of its own, and Settings takes none.
  render(cx) {
    const el = this.renderBody(cx);
    if (!DROP_PARTS.has(this.part)) return el;
    const drop = e => { const paths = (e?.paths ?? []).filter(Boolean); if (paths.length) setShared(DROP_KEY, { paths, at: Date.now() }); };
    return typeof el?.on_drop === "function" ? el.on_drop(drop) : div().size_full().on_drop(drop).child(el);
  }

  renderBody(cx) {
    if (this.part === "nameplate") return this.nameplate();
    if (this.part === "menu") return this.menu(cx);
    if (this.part === "tune") return this.tuneMenu(cx);
    if (this.part === "manager") return this.manager();
    if (this.part === "faces") return this.faces();
    if (this.part === "dialogue") return this.dialogue(cx);
    if (this.part === "phone") return this.phone(cx);
    if (this.part === "fonts") return this.fontPicker(cx);
    if (this.part === "ctx") return this.ctxMenu(cx);
    if (this.part === "lightbox") return this.lightbox(cx);
    if (this.part === "approval") return this.approvalModal(cx);
    return this.scene(cx);
  }

  // The whole window's background is the layout root's: set it when the shown look changes.
  // layout.set writes the layout file, so this happens only on a change. It goes through the
  // herdr-app CLI because run() refuses arguments nested more than 16 levels, and a layout tree
  // is deeper than that. One change runs at a time, and only the latest one wanted.
  background(path, cx) {
    if (checking()) return;
    const tree = layout();
    if (!tree || typeof tree !== "object") return;
    if (tree.background?.image === path) { this.bgWanted = null; return; }
    if (this.bgWanted === path) return;
    this.bgWanted = path;
    cx.spawn(async () => {
      while (this.bgBusy) await this.bgBusy;
      if (this.bgWanted !== path) return;
      const args = JSON.stringify({ layout: { ...layout(), background: { image: path, fit: "cover" } } });
      this.bgBusy = exec("herdr-app", ["do", "layout.set", args], { timeout: 15000 })
        .then(r => { if (r.code !== 0) throw new Error(r.stderr || r.stdout); })
        .catch(e => notify({ title: "Couldn't change the background", body: String(e?.message ?? e), level: "error" }));
      await this.bgBusy;
      this.bgBusy = null;
    });
  }

  // The agent the scene is about: the focused one, else the one shown last.
  current() {
    const list = agents();
    const f = focused();
    const here = f?.shown ?? f?.terminal;
    let a = list.find(x => x.address === here);
    if (a) this.last = a.address; else a = list.find(x => x.address === this.last) ?? list[0] ?? null;
    // A focused plain terminal (a shell face, see shells()) is the one shown; the scene keeps the
    // last agent's character.
    const sh = !list.some(x => x.address === here) ? shells().find(x => x.address === here) : null;
    if (sh) return { a: sh, list, c: a ? characterFor(a.address) : characters()[0] };
    return { a, list, c: a ? characterFor(a.address) : characters()[0] };
  }

  // ---------- scene: the character standing in the room, faces to switch agents ----------
  // Keeps the chat box centred under the scene (in "wide", see BOX_WIDE_MAX). The box is 7/9 of the room, at most BOX_MAX px,
  // between the spacers "box-left" and "box-right". A block with a max leaves its spare room on
  // its right, so the spacers get the same fixed width instead (px at zoom 1). The scene is as
  // wide as the box's row, so its width is the room.
  centerBox() {
    if (checking() || !this.sceneW) return;
    const tree = layout();
    const left = findNode(tree, "box-left"), right = findNode(tree, "box-right");
    if (!left || !right) return;
    const room = this.sceneW;
    // The gaps you see are even: the left one matches the one between the box and the phone,
    // which sits PHONE_SPACE into the right spacer (the rest of it is room for the pop-ups).
    let l, r;
    if (layoutOptions().box_size === "wide") {
      const gap = PHONE_ROOM - PHONE_SPACE;
      const box = Math.max(0, Math.min(BOX_WIDE_MAX, room - PHONE_ROOM - gap));
      const extra = Math.max(0, room - box - PHONE_ROOM - gap);
      l = gap + Math.floor(extra / 2);
      r = Math.max(0, Math.floor(room - box - l));
    } else {
      const box = Math.min(BOX_MAX, Math.round(room * 7 / 9));
      l = Math.max(0, Math.floor((room - box - PHONE_SPACE) / 2));
      r = Math.max(0, Math.floor(room - box - l));
    }
    const near = (n, px) => typeof n.size?.px === "number" && Math.abs(n.size.px - px) <= 2;
    if (near(left, l) && near(right, r)) { this.sideAsked = null; return; }
    const key = `${l}|${r}`;
    // Asked a moment ago: give it time. Asked longer ago and still not so: ask again. (2026-12-14:
    // a resize asked for at a passing size, as while the window opens, could land after the check
    // for the real size had passed, and the box stayed off-centre until the next resize.)
    if (this.sideAsked?.key === key && Date.now() - this.sideAsked.at < VIEW_RETRY_MS) return;
    this.sideAsked = { key, at: Date.now() };
    run("layout.resize", { id: "box-left", px: l });
    run("layout.resize", { id: "box-right", px: r });
  }

  // The face chips and "+", and the hovered face's topic ({topic, size, left}, left from the
  // row's left edge; null when none is hovered). Drawn by the "faces" strip when the layout has
  // one, else by the scene.
  chipRow(a, list, looks) {
    const cast = castOf(list), chars = characters();
    // A press on a face or "+" is theirs, not a window drag (the strip is window_drag).
    const own = (_e, cx) => cx.stop_propagation();
    // Each face says what its agent is doing, in a bubble at its top right (see MOOD):
    // typing hearts while working, a bobbing love note for a reply you haven't seen, a bobbing "!"
    // when it needs you; when idle, no bubble and the face fades a little.
    // A shell's face: its program's icon on a round tile, its name below; a click shows its tab.
    const shellChip = x => {
      const on = x.address === a?.address, size = on ? 52 : 44, p = x.program ?? {};
      const icon = p.icon ? (p.tint ? svg(p.icon).size(size * 0.5).text_color(p.color ?? "#ffffff") : image(p.icon).size(size * 0.5)) : div().text_size(16).font_bold().text_color("#ffffff").child(">_");
      return v_flex().id(`chip-${x.address}`).relative().gap(3).items_center().cursor_pointer()
        .on_mouse_down("left", own)
        .on_size_change((box, cx) => {
          const w = box.width / (Number(settings().zoom) || 1);
          if (Math.abs((this.chipW[x.address] ?? 0) - w) > 0.5) { this.chipW[x.address] = w; cx.notify(); }
        })
        .on_hover((over, cx) => {
          const was = this.hovered;
          if (over) this.hovered = x.address; else if (this.hovered === x.address) this.hovered = null;
          if (this.hovered !== was) cx.notify();
        })
        .on_click(() => run("pane.focus", { terminal: x.address }))
        .child(div().w(size).h(size).rounded_full().flex().items_center().justify_center()
          .bg(p.tile ?? "#2b2140").border_3().border_color(on ? "#ffffff" : "#ffd3e6").when(!on, el => el.opacity(0.85))
          .child(icon))
        .child(div().px(8).h(18).flex().items_center().rounded(9).bg(on ? "#e0559b" : "#00000055").text_size(10.5).font_semibold().text_color("#ffffff").child(p.name ?? "Terminal"));
    };
    const chip = x => {
      if (x.shell) return shellChip(x);
      const ch = chars.find(y => y.id === cast[x.address]) ?? chars[0];
      const on = x.address === a?.address;
      const m = MOOD[x.status === "done" && isSeen(x) ? "idle" : x.status] ?? MOOD.idle;
      const size = on ? 52 : 44;
      return v_flex().id(`chip-${x.address}`).relative().gap(3).items_center().cursor_pointer()
        .on_mouse_down("left", own)
        .on_size_change((box, cx) => {
          const w = box.width / (Number(settings().zoom) || 1);
          if (Math.abs((this.chipW[x.address] ?? 0) - w) > 0.5) { this.chipW[x.address] = w; cx.notify(); }
        })
        .on_hover((over, cx) => {
          const was = this.hovered;
          if (over) this.hovered = x.address; else if (this.hovered === x.address) this.hovered = null;
          if (this.hovered !== was) cx.notify();
        })
        .on_click(() => run("agent.focus", { terminal: x.address }))
        .child(div().relative().w(size).h(size)
          .child(div().when(Boolean(m.fade) && !on, el => el.opacity(m.fade))
            .child(face(ch, size, on ? "#ffffff" : "#ffd3e6", lookOf(ch, x.address, looks))))
          // A halo that breathes while it wants you or has news.
          .when(Boolean(m.halo), el => el.child(div().absolute().left(-5).top(-5).w(size + 10).h(size + 10).rounded_full()
            .border_3().border_color(m.halo).loop("opacity", { from: 0.25, to: 1, period: m.period })))
          .when(Boolean(m.text || m.frames), el => el.child(bubble(x.address, m))))
        .child(div().px(8).h(18).flex().items_center().rounded(9).bg(on ? "#e0559b" : "#00000055").text_size(10.5).font_semibold().text_color("#ffffff").child(ch.name));
    };
    // Faces grouped by space (option A, 2026-12-12): a see-through card per space with its name
    // and color dot on a tab, its agents in tab order, and its own "+" (new-menu for that space).
    // The shown space comes first, the rest in the sidebar's order.
    const groups = spaceGroups([...list, ...shells()]);
    // Left click: the default agent (startDefaultAgent); right click: new-menu, every choice.
    const newKey = defaultAgentKey();
    const nameOn = sp => newKey === "menu" ? null : knownOn((sp ?? spaces().find(s => s.active))?.machine).find(x => x.key === newKey)?.name ?? newKey;
    const add = sp => { const newName = nameOn(sp); return div().id(`chip-new-${sp?.id ?? "x"}`).mt(4).w(36).h(36).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
      .border_2().border_dashed().border_color("#ffffff").bg("#ffffff33").text_size(19).text_color("#ffffff")
      .hover(s => s.bg("#ffffff66")).on_mouse_down("left", own)
      .tooltip(newName ? `New ${newName}${sp?.name ? ` in ${sp.name}` : ""} · right-click for more` : "New agent…")
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openNewMenu(sp); })
      .on_click(() => startDefaultAgent(sp)).child("+"); };
    const card = (g, gi) => div().id(`space-${g.id}`).relative().flex_none()
      .on_size_change((box, cx) => {
        const w = box.width / (Number(settings().zoom) || 1);
        if (Math.abs((this.groupW[g.id] ?? 0) - w) > 0.5) { this.groupW[g.id] = w; cx.notify(); }
      })
      // At least as wide as its name tab, so a long name doesn't run over the next card.
      .child(h_flex().min_w(Math.round(g.name.length * 7.2 + 48)).gap(GROUP_CHIP_GAP).items_start().pl(GROUP_PAD_L).pr(8).pt(GROUP_PAD_T).pb(4).rounded(18)
        .bg(g.active ? "#3a1d33b3" : "#3a1d3380").border_2().border_color(g.active ? "#ffd3e6cc" : "#ffd3e666")
        .children(g.agents.map(chip)).child(add(g.space)))
      // The name tab; right-click for its menu (Close space, 2026-12-13, at the person's request).
      .child(h_flex().id(`space-tag-${g.id}`).absolute().top(-9).left(14).h(19).px(9).gap(5).items_center().rounded(10)
        .bg("#fff5fa").border_2().border_color("#f7a8cb").text_size(11).font_bold().text_color("#d94b91")
        .when(Boolean(g.space), el => el.on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openCtx([{ label: "Close space", act: "closespace", arg: g.space.id, icon: "×" }]);
        }))
        .child(div().w(8).h(8).rounded_full().bg(g.color)).child(g.name));
    // The hovered face's topic card: the cards before its own (and the gap between cards), its
    // card's padding, the chips before it in that card, then half the room its chip leaves.
    let hover = null;
    const gi = groups.findIndex(g => g.agents.some(x => x.address === this.hovered));
    if (gi >= 0) {
      const g = groups[gi], ci = g.agents.findIndex(x => x.address === this.hovered), x = g.agents[ci];
      const ready = groups.slice(0, gi).every(y => this.groupW[y.id]) && g.agents.slice(0, ci + 1).every(y => this.chipW[y.address]);
      if (ready) {
        const size = x.address === a?.address ? 52 : 44;
        const left = groups.slice(0, gi).reduce((s, y) => s + this.groupW[y.id] + GROUP_GAP, 0) + GROUP_PAD_L + 2
          + g.agents.slice(0, ci).reduce((s, y) => s + this.chipW[y.address] + GROUP_CHIP_GAP, 0) + (this.chipW[x.address] - size) / 2;
        hover = { topic: x.topic, size, left, top: 10 + GROUP_PAD_T + 2 + size + 3 + 18 + 10 };
      }
    }
    const row = h_flex().gap(GROUP_GAP).items_start().pt(10).children(groups.map(card))
      .when(!groups.length, r => r.child(add(spaces().find(s => s.active))));
    return { row, hover };
  }

  // ---------- faces: the top strip's face row, when the layout has a "faces" block ----------
  faces() {
    const { a, list } = this.current();
    const { row, hover } = this.chipRow(a, list);
    const key = hover ? `${hover.topic}|${hover.size}|${Math.round(hover.left)}` : null;
    if (key !== this.hoverKey) { this.hoverKey = key; setHover(hover); }
    return div().id("faces").relative().size_full().child(row.absolute().top(FACES_STRIP_TOP).left(18));
  }

  // Shows the dialogue or the terminal in the "vn-view" stack (see VIEW_KEY). The terminal gets
  // the keyboard when it is shown, so an answer can be typed at once.
  // Waiting on you ("blocked"): her question (hook/ask.cjs recorded it as she asked) is answered
  // in the dialogue (askCard); an approval prompt read from the screen pops up as a modal (APPROVAL,
  // 2026-12-13). Anything else switches to the terminal once,
  // and back to the dialogue when it's over; the Terminal/Dialogue word works throughout
  // (2026-12-12: it used to force the terminal, and switching did nothing).
  syncView(a, cx) {
    if (checking()) return;
    const stack = findNode(layout(), "vn-view");
    if (!stack) return;
    if (a && talks(a) && a.status === "blocked") {
      const key = `${a.address}|${a.since}`;
      if (this.blockKey !== key) {
        this.blockKey = key;
        cx.spawn(async cx => {
          let asked = false;
          try {
            const r = JSON.parse(await readTextFile(`${appHome()}/mods/date-sim/.cast/asks/${a.address}.json`));
            asked = Date.parse(r.at) >= (a.since ?? 0) - 10000; // recorded just before it blocked
          } catch {}
          if (this.blockKey !== key || asked) return;
          // An approval prompt the screen shows is answered in its modal (APPROVAL), not the terminal.
          // The screen can lag the status a little: look for it for a second before giving up.
          for (let t = 0; t < 5; t++) {
            if (this.blockKey !== key) return;
            if (approvalOnScreen(a.address)) return;
            await cx.sleep(250);
          }
          if (this.blockKey !== key) return;
          if (viewPref() === "dialogue") { this.forcedView = key; setShared(VIEW_KEY, "terminal"); }
        });
      }
    } else {
      this.blockKey = null;
      if (this.forcedView) {
        this.forcedView = null;
        if (viewPref() === "terminal") setShared(VIEW_KEY, "dialogue");
      }
    }
    const want = viewPref() === "dialogue" && a && talks(a) ? "dialogue" : "main";
    if (stack.active === want) { this.viewAsked = null; return; }
    // Asked a moment ago: give it time. Asked longer ago and still not showing: ask again
    // (2026-12-14: a new agent's tab took the stack back to the terminal after the ask, and the
    // view stayed there, its word still saying Dialogue, until it was flipped twice by hand).
    if (this.viewAsked?.want === want && Date.now() - this.viewAsked.at < VIEW_RETRY_MS) return;
    this.viewAsked = { want, at: Date.now() };
    run("layout.select", { stack: "vn-view", child: want });
    if (want === "main" && a) run(a.shell ? "pane.focus" : "agent.focus", { terminal: a.address });
    if (want === "dialogue") dialogueFocus.wanted = true;
  }

  // The side panel is a full-height column headed by its own bar ("panel-tabs"), so the strip's
  // bar ("tabs") is hidden while the panel is open. chat-tabs switches both when you click; this
  // puts them right if the panel was opened or closed some other way.
  syncBars() {
    if (checking()) return;
    const tree = layout(), panel = findNode(tree, "panel"), bar = findNode(tree, "tabs");
    if (!findNode(tree, "panel-tabs") || !panel || !bar) return;
    const hide = !panel.hidden;
    if (Boolean(bar.hidden) === hide) { this.barsAsked = null; return; }
    if (this.barsAsked === hide) return;
    this.barsAsked = hide;
    run(hide ? "layout.hide" : "layout.show", { id: "tabs" });
  }

  // Each finished response (trackLooks marks it pending) gets the look that fits its words
  // (mood.js, no model call): its last reply and your message before it, from its log. One read
  // per response; one that can't be read moves to the next look as before.
  readMoods(looks, list, cx) {
    if (checking()) return;
    this.moodBusy ??= new Set();
    for (const x of list) {
      const l = looks[x.address];
      const key = `${x.address}|${l?.turn}`;
      if (!l?.pending || this.moodBusy.has(key)) continue;
      this.moodBusy.add(key);
      cx.spawn(async cx => {
        let mood = null;
        try {
          if (talks(x)) {
            const args = JSON.stringify({ terminal: x.address, agent: kindOf(x)?.key ?? "", cwd: x.cwd ?? "", title: x.topic ?? "", max: 12 });
            const r = await exec("node", [`${appHome()}/mods/date-sim/dialogue.cjs`, encodeURIComponent(args)], { timeout: 15000 });
            const items = JSON.parse(r.stdout || "{}").items ?? [];
            const you = items.findLastIndex(i => i.kind === "you");
            const hers = items.slice(you + 1).filter(i => i.kind === "her" || i.kind === "ask").map(i => i.text);
            if (hers.length) mood = classify(hers.join("\n\n"), you >= 0 ? items[you].text : "");
          }
        } catch { /* mood stays null: the next look */ }
        settleLook(x.address, l.turn, mood);
        this.moodBusy.delete(key);
        cx.notify();
      });
    }
  }

  scene(cx) {
    this.centerBox();
    const { a, list, c } = this.current();
    this.syncView(a, cx);
    this.syncBars();
    const looks = trackLooks(list);
    this.readMoods(looks, list, cx);
    const look = lookOf(c, a?.address, looks);
    this.background(look?.stage ?? ROOM, cx);
    const tree = layout();
    const strip = Boolean(findNode(tree, "faces"));
    // ♥ Cast is in the top bar when its chat-tabs block has props.cast.
    const castUp = Boolean(findNode(tree, "tabs")?.content?.props?.cast);
    const { row, hover } = strip ? { row: null, hover: hoverBus.at } : this.chipRow(a, list, looks);
    const pill = (id, text, action) => h_flex().id(id).h(28).px(12).items_center().rounded(14).cursor_pointer()
      .bg("#fff5facc").border_2().border_color("#f7a8cb").text_size(11.5).font_semibold().text_color("#d94b91")
      .hover(s => s.bg("#ffffff")).on_click(action).child(text);
    // Standing art (a character without cards) is drawn at 1.12x the scene's height, so the
    // chat box below cuts her at the chest the way a visual novel's text box does. Art is 2:3
    // (600x900). A character with cards is the window's background instead.
    const h = Math.round((this.sceneH ?? 480) * 1.12), w = Math.round(h * 2 / 3);
    return div().id("scene").relative().size_full().overflow_hidden()
      .on_size_change((size, cx) => {
        const zoom = Number(settings().zoom) || 1, sh = size.height / zoom;
        this.sceneW = size.width / zoom;
        this.centerBox();
        if (Math.abs(sh - (this.sceneH ?? 0)) > 2) { this.sceneH = sh; cx.notify(); }
      })
      .when(!look, el => el.child(h_flex().absolute().left(0).right(0).top(4).justify_center()
        .child(div().w(w).h(h).flex_none().child(image(c.image).size_full()))))
      // The topic card is the row's last child (or the scene's), so it draws over every face.
      .when(!strip, el => el.child(row.absolute().top(18).left(18)
        .when(Boolean(hover), r => r.child(topicCard(hover.topic, hover.size, hover.left, hover.top)))))
      // Under the strip, it starts at the scene's top, with room for its tail.
      .when(strip && Boolean(hover), el => el.child(topicCard(hover.topic, hover.size, 18 + hover.left, 12)))
      .when(!castUp, el => el.child(h_flex().absolute().top(14).right(18).gap(8)
        .child(pill("scene-cast", "♥ Cast", () => openManager()))));
  }

  // ---------- nameplate: the name tab that sits on the chat box ----------
  nameplate() {
    const { a, c: who } = this.current();
    // A shell on screen: its program's name, and where it is in place of a mood line.
    const c = a?.shell ? { name: a.program?.name ?? "Terminal" } : who;
    const P = palette();
    // Scrolled past your last message: it replaces the mood line, on one line, without the
    // block quotes it carried. Only while the dialogue (not the terminal) is showing.
    const past = a && pastBus.at?.address === a.address && findNode(layout(), "vn-view")?.active === "dialogue"
      ? pastBus.at.text.split("\n").filter(l => !/^\s*>/.test(l)).join(" ").replace(/\s+/g, " ").trim() || pastBus.at.text.replace(/\s+/g, " ").trim()
      : "";
    // Left of the tag, the tall-chat button (see toggleTall), drawn like the window buttons' pills.
    const tall = isTall();
    const grow = h_flex().id("chat-tall").size(28).mb(8).flex_none().items_center().justify_center().rounded_full().cursor_pointer()
      .bg("#fff5facc").border_2().border_color("#f7a8cb").text_color("#d94b91").hover(s => s.bg("#ffffff"))
      .tooltip(tall ? "Shrink the chat" : "Expand the chat").on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => toggleTall()).child(svg(`mods/date-sim/art/chat-${tall ? "shrink" : "grow"}.svg`).size(16));
    return h_flex().size_full().items_end().pl(10)
      .child(grow)
      .child(h_flex().ml(10).h(42).px(34).items_center().rounded_tl(16).rounded_tr(16).bg(P.bubble)
        .border_t_2().border_l_2().border_r_2().border_color(P.bubbleBorder)
        .child(div().text_size(21).font_bold().text_color(P.accent).child(a ? c.name : "???")))
      // Left of the status line, the icon of what runs there (2026-12-14, at the person's request):
      // Claude Code, Codex and so on, from Herdr's program table (a.program, drawn as the shell
      // faces draw theirs), on a light round chip so coloured and one-colour icons both read.
      .when(Boolean(a?.program?.icon), el => el.child(div().id("chat-program").ml(12).mb(6).size(28).flex_none()
        .flex().items_center().justify_center().rounded_full().bg("#fff5fa").border_2().border_color(P.border)
        .tooltip(a.program.name ?? "")
        .child(a.program.tint ? svg(a.program.icon).size(19).text_color(a.program.color ?? P.accent) : image(a.program.icon).size(19))))
      // The status line sits on the scene, so it gets a pill in the chat box's colours to stay readable.
      .child(div().ml(a?.program?.icon ? 6 : 12).mb(8).min_w(0).h(24).px(12).flex().items_center().rounded(12)
        .bg(P.box).border_2().border_color(P.border)
        .child(div().min_w(0).truncate().text_size(12.5).font_semibold().text_color("#ffffff")
          .child(past ? `You: ${past}` : a?.shell ? (a.cwd ?? "Terminal") : a ? `${line(a)}` :"No one's here yet… press + to invite someone ♥")))
      .child(div().flex_1().min_w(12))
      .when(Boolean(a), el => el.child(this.closeButton(a, c)));
  }

  // Right end of the nameplate row: closes the agent on screen. The first click asks
  // ("Close <name>?"), a second within CLOSE_CONFIRM_MS closes its session (closeAgent).
  closeButton(a, c) {
    const asking = this.closing?.address === a.address && Date.now() < this.closing.until;
    const name = c?.name ?? "this agent";
    return h_flex().id("chat-close").h(28).mb(8).mr(4).px(12).gap(6).flex_none().items_center().rounded_full().cursor_pointer()
      .bg(asking ? "#d94b91" : "#fff5facc").border_2().border_color(asking ? "#ffffff" : "#f7a8cb")
      .text_color(asking ? "#ffffff" : "#d94b91").text_size(12.5).font_bold()
      .hover(s => s.bg(asking ? "#e0559b" : "#ffffff"))
      .tooltip(asking ? `Click again to close ${name}'s session` : `Close ${name}'s session`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (asking) { this.closing = null; closeAgent(a.address); }
        else this.closing = { address: a.address, until: Date.now() + CLOSE_CONFIRM_MS };
        cx.notify();
      })
      .child(svg("mods/workspace-chrome/x.svg").size(13))
      .child(asking ? `Close ${name}?` : "Close");
  }

  // ---------- dialogue: the conversation as dialogue, in place of the terminal ----------
  initDialogue(cx) {
    DIALOGUE.view = this;
    this.lines = []; // dialogue.cjs's items for this.linesFor
    this.linesFor = null; // the agent address the lines belong to
    this.loadKey = null; // address|turn|status last loaded for
    this.reading = false;
    // What was sent and isn't in the log yet: { text, at, agent, idle (it wasn't working when
    // sent), failed }. A send to an agent that wasn't working starts it within a second or two;
    // if it hasn't after SEND_CHECK_MS and the line isn't logged, the paste went somewhere else.
    this.sending = [];
    cx.timer.every(1000, cx => {
      const now = Date.now();
      let changed = false;
      for (const p of this.sending) {
        if (p.failed || !p.idle || now - p.at < SEND_CHECK_MS) continue;
        const x = agents().find(y => y.address === p.agent);
        // Not arrived: send it again through hc send at once (the button only shows if that fails too).
        if (x && x.status !== "working") { this.trail({ how: "check", text: p.text.slice(0, 60), agent: p.agent, failed: true, status: x.status }, cx); this.resend(p, cx); changed = true; }
        else p.idle = false; // it started: the line will show up in the log
      }
      // An answer to her question that hasn't gone through: redraw once, to offer the terminal.
      const ap = this.askPick;
      if (ap?.sent && !ap.lateShown && now - ap.sent > 7000 && this.ask?.tid === ap.tid) { ap.lateShown = true; changed = true; }
      if (changed) cx.notify();
    });
    this.pin = true; // keep the newest line in view; a wheel scroll up releases it until the next line
    // For the nameplate (see pastBus): each scroll child's height in scroll px, by index, and your
    // messages ({ index, text }, for the agent this.yoursFor); checked as the view scrolls, however it scrolls.
    this.kidH = [];
    this.yours = [];
    this.yoursFor = null;
    cx.timer.every(200, () => this.checkPast());
    this.restoreClip = null; // { kept, text, at }: the clipboard to put back after a send's paste
    // A plain scroll area's handle has no scroll_to_bottom (that's a virtual list's): the lines are
    // its direct children, and scroll_to_item(the last one, an empty row) goes to the end.
    this.scroll = ScrollHandle.new();
    // Several lines (2026-12-13, at the person's request): Shift+Enter starts a new line, Enter
    // sends. A textarea's submit says whether Shift was held; whether the textarea put a newline
    // in itself on that Enter isn't documented, so it's read from the text (see enterAdded).
    this.input = TextareaState.new({ placeholder: "Say something… (Enter to send, Shift+Enter for a new line)", rows: 1 });
    this.input.set_auto_grow(1, 6);
    this.typed = { last: "", prev: "" }; // the text at the last two changes, to see what an Enter added
    this.input.on("change", () => { const v = this.input.value(); if (v !== this.typed.last) this.typed = { prev: this.typed.last, last: v }; });
    // The agent whose draft is in the text box (none until the first render: swapDraft).
    this.draftFor = null; this.draftSaved = "";
    cx.timer.every(250, () => {
      if (checking() || !this.draftFor) return;
      const v = this.input.value();
      if (v !== this.draftSaved) { this.draftSaved = v; setDraft(this.draftFor, v); }
    });
    this.input.on("submit", (e, cx) => {
      const added = this.enterAdded();
      if (e?.shift) {
        // A new line: the textarea's own, or one put in here.
        if (!added) this.input.replace("\n");
        cx.notify();
        return;
      }
      // Send: without the newline this Enter put in, if it did.
      if (added) { this.input.set_value(added.before); this.typed = { prev: added.before, last: added.before }; }
      this.send(cx);
    });
    // Pasting an image (2026-12-12, at the person's request): Ctrl+V that finds no text gives
    // "paste_other". The handler only queues it, since async work started from an event handler
    // may never run; this init-made task does it (see pasteOther).
    this.pastes = [];
    this.pasteWake = null;
    this.input.on("paste_other", (_e, cx) => {
      const { a } = this.current();
      const kind = kindOf(a);
      this.trail({ how: "paste_other", agent: a?.address ?? null, kind: kind?.key ?? null }, cx);
      if (!a || !kind) return;
      // The placeholder shows at once (chat-attach), before the clipboard is even read.
      if (kind.imageKey) setShared(PASTE_KEY, { terminal: a.address, at: Date.now(), base: imageCount(promptText(a.address, kind.key)), file: null });
      this.pastes.push(a.address);
      const w = this.pasteWake; this.pasteWake = null; w?.();
    });
    cx.spawn(async cx => {
      // clip.exe reads the clipboard in ~0.1 s where PowerShell took ~1.2 s (see clip.cs).
      if (!checking()) this.clipExe = await this.clipHelper().catch(() => null);
      for (;;) {
        if (!this.pastes.length) await new Promise(r => { this.pasteWake = r; });
        const job = this.pastes.shift();
        if (typeof job === "string") await this.pasteOther(job, cx);
        else if (job) await this.attachFiles(job.address, job.paths, cx, { how: "drop" });
      }
    });
    // Files dropped anywhere in the window (DROP_KEY, see render). In the dialogue they attach to
    // the next message (attachFiles); in the terminal view they're pasted into the prompt as
    // quoted paths, as a drop on the terminal itself does. Only drops made since this view began.
    this.dropSeen = Date.now();
    cx.timer.every(100, cx => {
      const d = shared(DROP_KEY);
      if (!d?.at || d.at <= this.dropSeen) return;
      this.dropSeen = d.at;
      const { a } = this.current(), kind = kindOf(a);
      const paths = (d.paths ?? []).filter(Boolean);
      if (!a || !kind || !paths.length) { this.trail({ how: "drop", agent: a?.address ?? null, paths: paths.length, stopped: "no agent" }, cx); return; }
      if (viewPref() === "terminal") {
        this.deliver(a, paths.map(f => `"${f}"`).join(" ") + " ", { how: "drop", noEnter: true });
        this.trail({ how: "drop", agent: a.address, paths: paths.length, into: "terminal" }, cx);
        return;
      }
      if (kind.imageKey && paths.some(f => IMAGE_FILE.test(f)))
        setShared(PASTE_KEY, { terminal: a.address, at: Date.now(), base: imageCount(promptText(a.address, kind.key)), n: paths.filter(f => IMAGE_FILE.test(f)).length, files: [] });
      this.pastes.push({ address: a.address, paths });
      const w = this.pasteWake; this.pasteWake = null; w?.();
      this.trail({ how: "drop", agent: a.address, paths: paths.length }, cx);
    });
    // A send made while an image was still on its way waits here for it (see send): it goes once
    // the image is in the agent's prompt, or the paste is given up.
    this.held = [];
    cx.timer.every(100, cx => {
      if (!this.held.length) return;
      const ready = this.held.filter(h => !this.pasting(h.agent));
      if (!ready.length) return;
      this.held = this.held.filter(h => !ready.includes(h));
      for (const h of ready) {
        const a = agents().find(x => x.address === h.agent);
        if (!a) continue;
        // The 5 s check counts from now, not from while it waited.
        Object.assign(h.track, { at: Date.now(), idle: Boolean(h.text) && a.status !== "working" });
        this.deliver(a, h.text, { track: h.track, how: h.how });
      }
      cx.notify();
    });
    cx.timer.after(50, () => this.input.focus());
    // Her text between tool calls lands in the log while she works: read it again meanwhile.
    cx.timer.every(1500, cx => { const { a } = this.current(); if (a?.status === "working") this.read(a, cx); });
    // A send leaves its line on the clipboard for the paste: put the person's clipboard back once
    // the paste has had time to read it. (A timer made from a key or click handler may never fire,
    // so this one is made here.)
    // Sends and commands are delivered one at a time by deliverStep, from this init-made timer:
    // paste, see it land in the agent's prompt, Enter, see the prompt take it (see deliverStep).
    this.deliveries = []; // queued, see deliver()
    this.delivery = null; // the one under way
    cx.timer.every(DELIVER_TICK_MS, cx => this.deliverStep(cx));
    // The draft follows the view (2026-12-14, at the person's request: flipping between Terminal
    // and Dialogue lost what was typed). See handoffStep and draft.js.
    this.handView = viewPref(); // the view the draft was last placed for
    this.handJob = null;        // a move from the prompt into the box, under way
    this.viewByUs = 0;          // when this view flipped to the terminal itself (to answer a picker there)
    this.handBase = {};         // address -> the prompt's text when the view went to the terminal with nothing to paste
    cx.timer.every(25, cx => this.handoffStep(cx));
    cx.timer.every(200, cx => {
      const r = this.restoreClip;
      if (!r || this.delivery || Date.now() - r.at < 300) return;
      this.restoreClip = null;
      if (r.kept !== undefined && cx.read_from_clipboard() === r.text) cx.write_to_clipboard(r.kept);
    });
    // A question's answer, as the keys Claude Code's question screen takes (see answerKeys): one
    // step at a time, { terminal, key } or { paste } (the focused terminal, as sends do), each
    // given time to land before the next.
    this.ask = null; this.askFor = null; this.askPick = null;
    this.keySteps = []; this.keyAt = 0;
    cx.timer.every(30, cx => {
      if (!this.keySteps.length || Date.now() < this.keyAt) return;
      const s = this.keySteps.shift();
      if (s.view) { this.viewByUs = Date.now(); setShared(VIEW_KEY, s.view); } // after keys that open a picker (a kind's rewind keys)
      else if (s.paste !== undefined) {
        const kept = this.restoreClip ? this.restoreClip.kept : cx.read_from_clipboard();
        cx.write_to_clipboard(s.paste);
        this.restoreClip = { kept, text: s.paste, at: Date.now() };
        run("terminal.paste");
        this.keyAt = Date.now() + 350;
      } else {
        run("terminal.send_key", { keys: s.key, terminal: s.terminal });
        this.keyAt = Date.now() + (s.wait ?? 90);
      }
    });
    // Her approval prompt (a permission prompt: "Would you like to run…", "Do you want to
    // proceed?"), read from her screen while she's blocked. Not while her question (ask.by "keys")
    // is up: its screen is a numbered list too. It pops up as a modal (part "approval", see
    // APPROVAL) while the dialogue shows; closing it unanswered leaves a row in the chat
    // (approvalRow) that opens it again. Questions stay in the chat (askCard).
    this.approval = null; // { for: address|since, ap } (ap: approval.js parseApproval)
    cx.timer.every(400, cx => {
      if (checking()) return;
      const { a, c } = this.current();
      const key = a ? `${a.address}|${a.since}` : null;
      const ready = a && talks(a) && a.status === "blocked" && this.askChecked === key
        && !(this.ask && this.askFor === a.address && this.ask.by !== "message");
      const ap = ready ? approvalOnScreen(a.address) : null;
      const was = this.approval;
      if (!ap) { if (was) { this.approval = null; cx.notify(); } closeApproval(); return; }
      if (was?.for === key && was.ap.sig === ap.sig) was.ap = ap; // the cursor may have moved
      else { this.approval = { for: key, ap }; cx.notify(); }
      if (viewPref() !== "dialogue") { closeApproval(); return; }
      const id = `${key}|${ap.sig}`;
      if (APPROVAL.overlay && APPROVAL.id === id) {
        APPROVAL.ap = ap;
        // The modal ticks while it's open: no tick for a while means it was closed (Esc).
        if (Date.now() - APPROVAL.opened > 1500 && Date.now() - APPROVAL.alive > 1500) {
          APPROVAL.dismissed.add(id); APPROVAL.overlay = null; dialogueFocus.wanted = true; cx.notify();
        }
        return;
      }
      closeApproval();
      if (!APPROVAL.dismissed.has(id)) { openApproval(id, a.address, c?.name ?? "She", ap); cx.notify(); }
    });
  }

  // In the chat while her approval prompt waits: what she asks, and a way back to the modal when
  // it was closed unanswered (or to the terminal).
  approvalRow(a, name, P) {
    const { ap } = this.approval, id = `${this.approval.for}|${ap.sig}`;
    const open = Boolean(APPROVAL.overlay) && APPROVAL.id === id;
    const btn = (bid, label, click) => div().id(bid).h(26).px(12).flex().items_center().rounded(13).cursor_pointer().bg("#ffd27a").border_2().border_color("#ffffff")
      .text_size(12).font_bold().text_color("#7a3d00").hover(st => st.bg("#ffe2a0")).on_click(click).child(label);
    return h_flex().id("approval-row").gap(10).items_center().px(14).py(7).rounded(14).bg("#00000022").border_l_4().border_color("#ffd27a")
      .child(div().flex_1().min_w(0).text_size(13).text_color(P.text).child(`${name} needs your OK: ${ap.question}`))
      .when(!open, el => el.child(btn("approval-open", "Review ♥", (_e, cx) => { APPROVAL.dismissed.delete(id); openApproval(id, a.address, name, ap); cx.notify(); })))
      .child(div().id("approval-term").text_size(12).text_color(P.dim).cursor_pointer().hover(st => st.text_color("#ffffff"))
        .on_click(() => { APPROVAL.dismissed.add(id); closeApproval(); setShared(VIEW_KEY, "terminal"); }).child("terminal ▸"));
  }

  // The "approval" part: her approval prompt as a modal (see approval.js): what she wants to do,
  // then each option as a button. A click checks the screen still shows the same prompt, then
  // presses the option's shortcut, or moves the cursor to it and presses Enter (approvalKeys),
  // through the dialogue's key queue. The dialogue closes the modal once she's no longer blocked.
  // Choosing "No" (Esc) leaves her waiting for what to do instead: say it in the chat.
  approvalModal(cx) {
    const P = palette(), font = fontPref(), fs = font.size;
    const lh = px => `${Math.round(px * 1.6)}px`, tight = px => `${Math.round(px * 1.4)}px`;
    const ap = APPROVAL.ap, me = props()?.overlay;
    if (!ap || (APPROVAL.overlay && me && APPROVAL.overlay !== me)) { // left over (a reload, a newer one)
      if (!checking()) cx.spawn(async () => closeOverlay(me));
      return div();
    }
    const pick = APPROVAL.pick, sent = pick?.sent ?? null, late = sent && Date.now() - sent > 6000;
    const close = () => { APPROVAL.dismissed.add(APPROVAL.id); closeApproval(); dialogueFocus.wanted = true; };
    const choose = o => (_e, cx) => {
      if (APPROVAL.pick?.sent) return;
      const now = approvalOnScreen(APPROVAL.address);
      if (!now || now.sig !== ap.sig) {
        notify({ title: "That prompt changed", body: "Have a look at the new one ♥", timeout: 4000 });
        closeApproval();
        return;
      }
      const keys = approvalKeys(now, o), steps = keys.map(k => ({ terminal: APPROVAL.address, key: k, wait: 120 }));
      APPROVAL.pick = { index: o.index, sent: Date.now() };
      const v = DIALOGUE.view;
      if (v) { v.keySteps.push(...steps); v.trail({ how: "approve", agent: APPROVAL.address, option: o.label.slice(0, 60), keys }, cx); v.pin = true; }
      else for (const s of steps) run("terminal.send_key", { keys: s.key, terminal: s.terminal });
      cx.notify();
    };
    const lines = ap.body ? ap.body.split("\n") : [];
    const shown = lines.length > 24 ? [...lines.slice(0, 24), `… ${lines.length - 24} more lines in the terminal`] : lines;
    const cs = Math.max(11, fs - 1.5), L = Math.round(cs * 1.6);
    const option = o => {
      const on = pick?.index === o.index, no = o.key === "esc" || /^no\b/i.test(o.label);
      return h_flex().id(`ap-${o.index}`).w_full().gap(8).items_center().px(12).py(4).rounded(12).border_2()
        .bg(on ? P.accent : P.bubble).border_color(on ? "#ffffff" : P.bubbleBorder)
        .when(!sent, el => el.cursor_pointer().hover(st => st.border_color(P.accent).bg(on ? P.accentHover : "#ffffff")).on_click(choose(o)))
        .when(Boolean(sent) && !on, el => el.opacity(0.45))
        .child(div().flex_none().text_size(fs - 1).text_color(on ? "#ffffff" : P.accent).child(on ? "♥" : no ? "✕" : "♡"))
        .child(div().flex_1().min_w(0).text_size(fs - 1.5).line_height(tight(fs - 1.5)).font_medium().text_color(on ? "#ffffff" : P.bubbleText).child(o.label))
        .when(Boolean(o.key), el => el.child(div().flex_none().text_size(11).text_color(on ? "#ffffffcc" : `${P.bubbleText}88`).child(o.key === "esc" ? "Esc" : o.key)));
    };
    return v_flex().id("approval-modal").size_full().rounded(18).bg(P.box).border_3().border_color(P.border).overflow_hidden()
      .when(Boolean(font.family), el => el.font_family(font.family)) // the dialogue's font ("Aa Text")
      .child(v_flex().id("approval-scroll").flex_1().min_h(0).overflow_y_scroll().px(20).pt(14).pb(16).gap(8)
        .child(h_flex().w_full().items_center()
          .child(div().flex_1().text_size(12).font_semibold().text_color("#ffd27a").child(`♥ ${APPROVAL.name} needs your OK`))
          .child(div().id("ap-close").size(24).flex().items_center().justify_center().rounded(12).cursor_pointer().text_size(13).text_color(P.dim)
            .hover(st => st.bg("#ffffff22").text_color("#ffffff")).on_click(close).child("✕")))
        .when(Boolean(ap.title), el => el.child(div().text_size(fs - 2.5).font_semibold().text_color(P.soft).child(ap.title)))
        .child(div().text_size(fs + 1).line_height(lh(fs + 1)).font_semibold().text_color(P.text).child(ap.question))
        .when(shown.length > 0, el => el.child(div().w_full().rounded(10).bg(P.code).border_1().border_color(`${P.border}44`)
          .px(12).py(8).font_family(settings().font_family).text_size(cs).line_height(`${L}px`).text_color("#fff7fb")
          .child(shown.join("\n"))))
        .child(v_flex().w_full().gap(5).pt(2).children(ap.options.map(option)))
        .child(h_flex().w_full().justify_center().gap(14).items_center().pt(2)
          .when(Boolean(sent) && !late, el => el.child(div().text_size(12.5).text_color(P.soft).child("♥ Answer sent…")))
          .child(div().id("ap-terminal").text_size(12).text_color(P.dim).cursor_pointer()
            .hover(st => st.text_color("#ffffff")).on_click(() => { close(); setShared(VIEW_KEY, "terminal"); })
            .child(late ? "Hmm, it didn't go through. Answer in the terminal ▸" : "or answer in the terminal ▸"))));
  }

  // The keys that answer Claude Code's question screen (AskUserQuestion), as tested on 2.1.346:
  // - one choice: its number, which also moves on to the next question (or sends a lone one);
  // - several (multiSelect): each number toggles one, the cursor stays on the first row, and
  //   Down past the options and "Type something else" reaches Next (Submit for a lone one): Enter;
  // - your own words: "Type something else" (number N+1 for one choice, Down N times for
  //   several), then the words pasted (that ticks it), then Enter (Down, Enter for several);
  // - with more than one question a review screen comes last: 1 is "Submit answers".
  // pick: per question { one: index | null, many: Set, other: "words" | "" }.
  answerKeys(ask, pick, terminal) {
    const steps = [], key = (k, wait) => steps.push({ terminal, key: k, wait });
    ask.questions.forEach((q, qi) => {
      const p = pick[qi], n = q.options.length, other = (p.other ?? "").trim();
      if (!q.multiSelect) {
        if (other) { key(String(n + 1), 200); steps.push({ paste: other }); key("enter", 400); }
        else key(String(p.one + 1), 400);
      } else {
        for (const i of [...p.many].sort()) key(String(i + 1));
        if (other) { for (let i = 0; i < n; i++) key("down"); steps.push({ paste: other }); key("down"); }
        else for (let i = 0; i <= n; i++) key("down");
        key("enter", 400);
      }
    });
    if (ask.questions.length > 1) key("1");
    return steps;
  }

  // A question's answer as a message, for agents that take it as your next message (ask.by
  // "message"): the chosen words alone for one question; else each question, then its answer.
  answerText(ask, pick) {
    const said = ask.questions.map((q, qi) => {
      const p = pick[qi], other = (p.other ?? "").trim();
      const chosen = q.multiSelect ? [...p.many].sort().map(i => q.options[i]?.label) : p.one !== null ? [q.options[p.one]?.label] : [];
      return [...chosen.filter(Boolean), ...(other ? [other] : [])].join(", ");
    });
    return said.length === 1 ? said[0] : ask.questions.map((q, qi) => `> ${q.question.replace(/\n/g, "\n> ")}\n\n${said[qi]}`).join("\n\n");
  }

  // Her question (AskUserQuestion) as a visual novel's choice menu, in the dialogue: each option a
  // wide button, and "Something else…" for your own words. A lone question with one choice is
  // answered on click; otherwise pick, then "Send answer". ask.by says how the answer goes back:
  // "keys" to Claude Code's question screen (answerKeys), so the terminal never has to show;
  // "message" as an ordinary message (answerText), for agents whose question ends their turn (Codex).
  askCard(a, name, P, fs, lh) {
    const tight = px => `${Math.round(px * 1.4)}px`; // choices: tighter than the dialogue's 1.8
    const ask = this.ask, qs = ask.questions;
    if (this.askPick?.tid !== ask.tid) this.askPick = { tid: ask.tid, sent: null, qs: qs.map(() => ({ one: null, many: new Set(), other: "", open: false, input: null })) };
    const pick = this.askPick, sent = pick.sent;
    const instant = qs.length === 1 && !qs[0].multiSelect;
    const words = p => p.open && p.input ? p.input.value().trim() : "";
    const done = p => Boolean(words(p)) || p.one !== null || p.many.size > 0;
    const send = cx => {
      if (pick.sent || !pick.qs.every(done)) { pick.nudge = true; cx.notify(); return; }
      for (const p of pick.qs) p.other = words(p);
      pick.sent = Date.now();
      if (ask.by === "message") this.sendText(this.answerText(ask, pick.qs), cx, "answer");
      else this.keySteps.push(...this.answerKeys(ask, pick.qs, a.address));
      this.trail({ how: "answer", by: ask.by ?? "keys", agent: a.address, tid: ask.tid, keys: this.keySteps.length }, cx);
      this.pin = true;
      cx.notify();
    };
    const late = sent && Date.now() - sent > 7000;
    // An option: a wide pill, a heart that fills when it's picked.
    const choice = (id, on, label, desc, click) => h_flex().id(id).w_full().max_w(680).gap(12).items_center()
      .px(12).py(4).rounded(12).border_2()
      .bg(on ? P.accent : P.bubble).border_color(on ? "#ffffff" : P.bubbleBorder)
      .when(!sent, el => el.cursor_pointer().hover(st => st.border_color(P.accent).bg(on ? P.accentHover : "#ffffff")).on_click(click))
      .when(Boolean(sent) && !on, el => el.opacity(0.45))
      .child(div().flex_none().text_size(fs - 1).text_color(on ? "#ffffff" : P.accent).child(on ? "♥" : "♡"))
      .child(v_flex().flex_1().min_w(0).gap(0)
        .child(div().text_size(fs - 1.5).line_height(tight(fs - 1.5)).font_medium().text_color(on ? "#ffffff" : P.bubbleText).child(label))
        .when(Boolean(desc), el => el.child(div().text_size(fs - 3).line_height(tight(fs - 3)).text_color(on ? "#ffffffcc" : `${P.bubbleText}aa`).child(desc))));
    const question = (q, qi) => {
      const p = pick.qs[qi];
      const toggle = i => (_e, cx) => {
        if (q.multiSelect) { if (p.many.has(i)) p.many.delete(i); else p.many.add(i); }
        else { p.one = i; p.open = false; }
        pick.nudge = false;
        if (instant) send(cx); else cx.notify();
      };
      const openOther = (_e, cx) => {
        if (!p.input) {
          p.input = InputState.new({ placeholder: "Say it in your own words… (Enter)" });
          p.input.on("submit", (_ev, cx) => { if (!words(p)) return; if (!q.multiSelect) p.one = null; if (instant) send(cx); else cx.notify(); });
          p.input.on("change", (_ev, cx) => { if (!q.multiSelect && words(p)) p.one = null; cx.notify(); });
        }
        p.open = !p.open || !q.multiSelect;
        if (!q.multiSelect) p.one = null;
        cx.spawn(async () => p.input.focus());
        cx.notify();
      };
      const mine = Boolean(words(p)) || (p.open && !q.multiSelect);
      return v_flex().w_full().items_center().gap(5)
        .child(v_flex().w_full().max_w(680).gap(2)
          .when(qs.length > 1 && Boolean(q.header), el => el.child(div().text_size(11).font_bold().text_color(P.soft).child(`♥ ${q.header}`)))
          .child(div().text_size(fs + 1).line_height(lh(fs + 1)).font_semibold().text_color(P.text).child(q.question))
          .when(q.multiSelect, el => el.child(div().text_size(fs - 3).text_color(P.dim).child("Pick as many as you like"))))
        .children(q.options.map((o, i) => choice(`ask-${qi}-${i}`, q.multiSelect ? p.many.has(i) : p.one === i, o.label, o.description, toggle(i))))
        .child(choice(`ask-${qi}-other`, mine, "Something else…", p.open ? "" : "Tell her in your own words", openOther))
        .when(p.open && Boolean(p.input) && !sent, el => el.child(div().id(`ask-${qi}-words`).w_full().max_w(680).h(36).px(12).flex().items_center()
          .rounded(18).bg(P.input).border_2().border_color(P.border).text_size(14).text_color("#ffffff")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(p.input).w_full())));
    };
    return v_flex().id("ask-card").w_full().gap(10).pt(2).pb(4)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(div().text_size(11).font_semibold().text_color("#ffd27a").child(`${name} asks you…`))
      .children(qs.map(question))
      .child(h_flex().w_full().justify_center().gap(14).items_center()
        .when(!instant && !sent, el => el.child(div().id("ask-send").h(36).px(18).flex().items_center().rounded(18).cursor_pointer()
          .bg(P.accent).border_2().border_color("#ffffff").text_size(13).font_semibold().text_color("#ffffff")
          .hover(st => st.bg(P.accentHover)).on_click((_e, cx) => send(cx)).child("Send answer ♥")))
        .when(Boolean(pick.nudge) && !sent, el => el.child(div().text_size(12).text_color("#ffd27a").child("Pick an answer for each question first ♥")))
        .when(Boolean(sent) && !late, el => el.child(div().text_size(12.5).text_color(P.soft).child("♥ Answer sent…")))
        .when(Boolean(late) || !sent, el => el.child(div().id("ask-terminal").text_size(12).text_color(P.dim).cursor_pointer()
          .hover(st => st.text_color("#ffffff")).on_click(() => setShared(VIEW_KEY, "terminal"))
          .child(late ? "Hmm, it didn't go through. Answer in the terminal ▸" : "or answer in the terminal ▸"))));
  }

  // She's waiting on something the dialogue can't answer (a permission prompt…): a way to it.
  needsTerminal(name, P) {
    return h_flex().id("needs-terminal").gap(10).items_center().px(14).py(8).rounded(14).bg("#00000022").border_l_4().border_color("#ffd27a")
      .child(div().text_size(13).text_color(P.text).child(`${name} needs you in the terminal.`))
      .child(div().id("needs-terminal-go").h(28).px(12).flex().items_center().rounded(14).cursor_pointer().bg("#ffd27a").border_2().border_color("#ffffff")
        .text_size(12).font_bold().text_color("#7a3d00").hover(st => st.bg("#ffe2a0"))
        .on_click(() => setShared(VIEW_KEY, "terminal")).child("Show terminal ▸"));
  }

  // Another agent picked (or the first render after a reload): the text box's words go to the
  // agent they were typed for, and the new agent's draft comes back.
  // Puts words into an agent's draft: the text box when it's that agent's, else its saved draft.
  // first: ahead of what's there (words coming back), else after it.
  // Returns { was, now }, to take it back with setBox.
  putDraft(address, text, first) {
    const join = (was, add) => !was.trim() ? add : first ? `${add}\n${was}` : `${was}\n${add}`;
    if (this.draftFor === address) {
      const was = this.input.value(), now = join(was, text);
      this.setBox(address, now);
      return { was, now };
    }
    const was = drafts()[address] ?? "", now = join(was, text);
    setDraft(address, now);
    return { was, now };
  }

  // Sets the text box (and the agent's saved draft) to v.
  setBox(address, v) {
    this.input.set_value(v);
    this.typed = { prev: v, last: v };
    this.draftSaved = v;
    setDraft(address, v);
  }

  // The draft follows the view when it flips (2026-12-14, at the person's request), every 60 ms:
  //   to the terminal: the box's words are pasted into the agent's prompt without Enter, and the
  //     box empties; if the paste doesn't land, they come back to the box.
  //   to the dialogue: the prompt's words (draft.js readDraft) come into the box and keys take
  //     them out of the prompt (clearKeys); images stay there, and the next send joins them.
  // Left alone: an agent that's blocked (its screen is a prompt or a question, which pasted words
  // or keys would answer), flips this view made itself (viewByUs: a picker opened by rewind), and
  // a prompt holding pasted text the screen doesn't show. Traced as "handoff" in send-debug.json.
  handoffStep(cx) {
    if (checking()) return;
    if (this.handJob) return this.handoffRun(cx);
    const view = viewPref();
    if (view === this.handView) return;
    this.handView = view;
    if (Date.now() - this.viewByUs < 1500) return;
    const { a } = this.current(), kind = kindOf(a);
    if (!a || !kind || a.status === "blocked") return;
    if (view === "terminal") return this.draftToTerminal(a, kind, cx);
    this.handJob = { a: a.address, key: kind.key, step: "read", at: Date.now(), passes: 0 };
    this.handoffRun(cx); // its first step now: the box fills in this tick when it can
  }

  draftToTerminal(a, kind, cx) {
    if (this.draftFor !== a.address) return;
    const text = this.input.value();
    // Nothing to paste: what the prompt shows now is its placeholder (or words already there),
    // so the same text on the way back isn't put in the box before the probe says it's yours.
    if (!text.trim()) {
      const r = promptRows(a.address, kind.key), d = r ? readDraft(r.lines, r.cols) : null;
      if (d?.text) this.handBase[a.address] = d.text; else delete this.handBase[a.address];
      return;
    }
    delete this.handBase[a.address];
    this.input.set_value("");
    this.typed = { prev: "", last: "" };
    this.draftSaved = "";
    setDraft(a.address, "");
    this.deliver(a, text, { how: "handoff", noEnter: true, onDone: result => {
      this.trail({ how: "handoff", to: "terminal", agent: a.address, chars: text.length, result }, cx);
      if (result === "pasted" || result === "pasted blind") return;
      this.putDraft(a.address, text, true);
      notify({ title: "Your words stayed in the dialogue ♥", body: "They couldn't be put in the terminal's prompt. Flip back to Dialogue to find them.", timeout: 5000 });
    } });
    this.deliverStep(cx); // start it in this tick
  }

  // The move from the prompt into the box, a step a tick (keys need a moment to show on screen):
  //   read    the prompt; nothing to move, or pasted text in it: done. Else its words go into the
  //           box at once (2026-12-14, at the person's request: waiting for the probe made the box
  //           fill a moment late), unless they may be the empty prompt's placeholder (a known one,
  //           or what the prompt showed when the view went to the terminal with nothing to paste).
  //           Then type PROBE.
  //   probe   the prompt changed: Backspace the probe. If the probe stood alone, the "words" were
  //           the placeholder: done, and taken back out of the box if they went in. Else they go
  //           in now if they're not in yet.
  //   settle  the prompt reads as before the probe.
  //   clear   keys take them out of the prompt; check looks again (a wrap read wrong can leave a
  //           character or two), at most 3 rounds.
  handoffRun(cx) {
    const j = this.handJob, now = Date.now();
    const done = (result, more = {}) => {
      this.handJob = null;
      this.trail({ how: "handoff", to: "dialogue", agent: j.a, result, ...more }, cx);
    };
    const a = agents().find(x => x.address === j.a);
    if (!a || a.status === "blocked") return done("stopped", { status: a?.status ?? null });
    const look = () => { const r = promptRows(j.a, j.key); return r ? readDraft(r.lines, r.cols) : null; };
    const same = (x, y) => Boolean(x && y) && x.text === y.text && x.units.length === y.units.length;
    const key = k => run("terminal.send_key", { keys: k, terminal: j.a });
    switch (j.step) {
      case "read": {
        const d = look();
        if (!d || !/\S/.test(d.text)) return done("nothing");
        if (d.pasted) return done("pasted text stays");
        j.before = d;
        const maybe = knownPlaceholder(d.text, j.key) || this.handBase[j.a] === d.text;
        delete this.handBase[j.a];
        if (!maybe) { j.shown = this.putDraft(j.a, d.text, false); cx.notify(); }
        key(PROBE); j.step = "probe"; j.at = now;
        return;
      }
      case "probe": {
        const d = look();
        // Not seen: the words stay in the box only if they were put there (they were read as yours).
        if (!d || same(d, j.before)) { if (now - j.at > 800) done("probe not seen", { shown: Boolean(j.shown) }); return; }
        key("backspace");
        if (onlyProbe(d)) {
          // Back out of the box, unless it was typed in since.
          if (j.shown && this.draftFor === j.a && this.input.value() === j.shown.now) { this.setBox(j.a, j.shown.was); cx.notify(); }
          return done("placeholder", { shown: Boolean(j.shown) });
        }
        if (!j.shown) { j.shown = this.putDraft(j.a, j.before.text, false); cx.notify(); }
        j.step = "settle"; j.at = now;
        return;
      }
      case "settle": {
        const d = look();
        if (!same(d, j.before)) { if (now - j.at > 800) done("probe stuck", { prompt: d?.text?.slice(0, 80) ?? null }); return; }
        j.clear = d; j.step = "clear";
        return;
      }
      case "clear":
        for (const k of clearKeys(j.clear, j.key)) key(k);
        j.passes++; j.step = "check"; j.at = now;
        return;
      case "check": {
        if (now - j.at < 250) return;
        const d = look();
        // Empty, or showing the placeholder again (text that wasn't part of the draft).
        if (!d || !/\S/.test(d.text) || !j.before.text.includes(d.text)) return done("moved", { chars: j.before.text.length, passes: j.passes });
        if (d.pasted || j.passes >= 3) return done("left over", { prompt: d.text.slice(0, 80) });
        j.clear = d; j.step = "clear";
        return;
      }
    }
  }

  swapDraft(to) {
    if (checking() || this.draftFor === to) return;
    if (this.draftFor) setDraft(this.draftFor, this.input.value());
    this.draftFor = to;
    const d = (to && drafts()[to]) || "";
    if (this.input.value() !== d) this.input.set_value(d);
    this.draftSaved = d;
  }

  async read(a, cx) {
    if (!a) return;
    // One read at a time; one asked for meanwhile (another agent picked while the shown one's
    // working re-read runs) goes next, rather than being lost until that agent's status changes.
    if (this.reading) { this.readNext = a; return; }
    this.reading = true;
    try {
      const args = JSON.stringify({ terminal: a.address, agent: kindOf(a)?.key ?? "", cwd: a.cwd ?? "", title: a.topic ?? "", max: 40 });
      // URI-encoded: Windows would mangle the quotes of a JSON argument.
      const r = await exec("node", [`${appHome()}/mods/date-sim/dialogue.cjs`, encodeURIComponent(args)], { timeout: 15000 });
      const got = JSON.parse(r.stdout || "{}");
      const items = got.items ?? [];
      // A question waiting for your answer (see askCard). A new one starts with nothing picked.
      const ask = got.ask ?? null;
      if (JSON.stringify(ask) !== JSON.stringify(this.ask) || this.askFor !== a.address) {
        if (ask?.tid !== this.ask?.tid) this.askPick = null;
        this.ask = ask; this.askFor = a.address; cx.notify();
      }
      if (a.status === "blocked" && this.askChecked !== `${a.address}|${a.since}`) { this.askChecked = `${a.address}|${a.since}`; cx.notify(); }
      if (this.linesFor === a.address && JSON.stringify(items) === JSON.stringify(this.lines)) return;
      this.lines = items;
      this.linesFor = a.address;
      this.makeCode(items);
      this.found = Boolean(got.transcript);
      this.transcript = got.transcript ?? null;
      this.session = got.session ?? null; // the id to fork the conversation by (Fork chat)
      // A send leaves its bubble once the log has it: matched without spaces or 🖼 (the log puts one
      // per image before your text), and only by a line logged since it was sent (or one with no
      // time), so an older line just like it doesn't take a new one's place. Before 2026-12-13
      // the match was exact, so a line sent with an image kept its bubble forever, below the replies.
      // Since 2026-12-15 a logged line that contains the sent one counts too ("when when we…" for
      // "when we…", words a view flip left in the prompt), and a bubble over a minute old goes
      // once any line of yours has been logged since it was sent: before, a line logged a little
      // differently kept its bubble under every reply until the mod restarted.
      const yours = items.filter(i => i.kind === "you").map(i => ({ text: looseText(i.text), at: Date.parse(i.at) || 0 }));
      const since = (y, p) => !y.at || y.at >= p.at - 10000;
      const logged = p => yours.some(y => since(y, p) && (y.text === looseText(p.text) || (looseText(p.text) && y.text.includes(looseText(p.text)))))
        || (Date.now() - p.at > 60000 && yours.some(y => y.at >= p.at));
      this.sending = this.sending.filter(p => p.agent !== a.address || !logged(p));
      this.pin = true; // a new line: show it
      cx.notify();
    } catch { /* keep what is shown */ } finally {
      this.reading = false;
      const next = this.readNext; this.readNext = null;
      if (next) this.read(next, cx);
    }
  }

  // Tells the nameplate (pastBus) the newest of your messages that is all above the view, your
  // latest one included, unless the view is at its end. The scroll handle can't say where a
  // child is, so a row's bottom is the heights of the rows up to it plus the gaps between them.
  checkPast() {
    const yours = this.yours ?? [];
    if (!yours.length || this.atBottom()) return setPast(null);
    const off = Math.abs(this.scroll.offset().y);
    // The scroll area is DLG_VIEW tall and only its bottom visH shows, under DLG_TOP's spacer
    // (see dlgTop): the view's top, in row px, is the offset plus the hidden part less the spacer.
    const shown = off + DLG_VIEW - (this.visH ?? DLG_VIEW) - (this.topPad ?? 0) - DLG_GAP;
    let above = null, bottom = 0;
    for (let i = 0, k = 0; i <= yours[yours.length - 1].index; i++) {
      if (this.kidH[i] === undefined) return setPast(null); // not measured yet
      bottom += this.kidH[i] + (i ? DLG_GAP : 0);
      if (i !== yours[k].index) continue;
      if (bottom > shown) break; // this one is still (partly) on screen, and so is every later one
      above = k++;
    }
    setPast(above !== null ? { address: this.yoursFor, text: yours[above].text } : null);
  }

  // Whether the dialogue is scrolled to its end (read after layout: a handler or a task).
  atBottom() {
    // The offset is negative once scrolled down (the content moves up), so use its size.
    const o = Math.abs(this.scroll.offset().y), v = this.scroll.viewport_size().height, c = this.scroll.content_size().height;
    return o + v >= c - 24; // a wheel step can stop a little short of the very end
  }

  // The text must not move when the box changes height (the tall-chat button, a window resize).
  // A scroll area keeps its top when its viewport resizes, and the handle can't set an offset, so
  // the viewport never resizes: "dlg-scroll" is always DLG_VIEW tall, held to the bottom of a
  // clipping box that shows only its lowest visH px. Growing or shrinking the box shows more or
  // less of it above; nothing inside moves, and the end stays at the bottom. The rows sit under
  // a top spacer (a first child: as padding it was counted again past the end), so that scrolled right up, the first row is still in the shown part:
  // DLG_VIEW less the smallest height the box has had (vMin), and never less than what puts a
  // short conversation at the bottom (DLG_VIEW less the rows' height). It doesn't change when
  // the box grows, so the text doesn't either; scrolled right up in the tall box, there is room
  // above the first row.
  dlgTop(count) {
    let rows = 0;
    for (let i = 0; i < count; i++) {
      if (this.kidH[i] === undefined) return this.topPad ?? DLG_VIEW - (this.vMin ?? 160);
      rows += this.kidH[i] + (i ? DLG_GAP : 0);
    }
    this.topPad = Math.max(0, Math.round(Math.max(DLG_VIEW - rows - 2 * DLG_GAP - 1, DLG_VIEW - (this.vMin ?? 160))));
    return this.topPad;
  }

  // A paste with no text: an image, or files copied in Explorer. An image goes to the agent's
  // own image paste (its kind's imageKey, kinds.js; Alt+V for Claude Code, as chat-tabs.paste does
  // in the terminal, and for Codex): it attaches it to its prompt as "[Image #N]", chat-attach
  // previews it under the box (Claude Code), and the next send's text joins it. Copied image files
  // paste into the prompt as if dropped, which makes them [Image #N] too; other files go into the
  // text box as quoted paths, so you see them before sending.
  // clip.exe saves the clipboard's image as the strip's instant preview, so the agent's own copy
  // (written a second or two later) isn't waited for. Previews are copied under chat-attach's
  // .cache, since image() loads only files under herdr-app.
  async pasteOther(address, cx) {
    const started = Date.now();
    let files = [], preview = null, via = "powershell";
    if (this.clipExe) {
      try {
        const dir = `${appHome()}/mods/chat-attach/.cache`, name = `paste-${started}.png`;
        await fsp.mkdir(dir, { recursive: true });
        const r = await exec(this.clipExe, [`${dir}/${name}`.replace(/\//g, "\\")], { timeout: 5000 });
        if (r.code === 0) {
          via = "clip";
          for (const l of r.stdout.split(/\r?\n/)) {
            if (l.startsWith("F\t")) files.push(l.slice(2).trim());
            else if (l.startsWith("I\t")) preview = `mods/chat-attach/.cache/${name}`;
          }
        }
      } catch {}
    }
    if (via !== "clip") {
      try {
        const r = await exec("powershell", ["-NoProfile", "-STA", "-Command",
          "Add-Type -AssemblyName System.Windows.Forms; if ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) { [System.Windows.Forms.Clipboard]::GetFileDropList() | ForEach-Object { [Console]::Out.WriteLine($_) } }"], { timeout: 5000 });
        files = r.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      } catch {}
    }
    const kind = kindOf(agents().find(x => x.address === address));
    // Copied files: attached as dropped ones are (attachFiles).
    if (files.length) return this.attachFiles(address, files, cx, { how: "paste files", fromClipboard: true, via, started });
    const how = kind?.imageKey ? "image" : "image (agent takes none)";
    if (how === "image") run("terminal.send_key", { keys: kind.imageKey, terminal: address });
    // The placeholder: the image itself now, or gone when nothing is coming.
    const pend = shared(PASTE_KEY);
    if (pend?.terminal === address) setShared(PASTE_KEY, how === "image" ? { ...pend, files: [preview] } : null);
    this.trail({ how: `paste ${how}`, agent: address, via, preview: Boolean(preview), ms: Date.now() - started }, cx);
    this.input.focus();
    cx.notify();
  }

  // Files for her next message, dropped on the chat or copied and pasted. Images go into her
  // prompt as their quoted paths, which Claude Code and Codex make [Image #N] (as a drop on the
  // terminal does), with a preview tile at once (copied under chat-attach's .cache: image() loads
  // only files under herdr-app). Copied images only are pasted with Herdr's own paste, which
  // leaves the clipboard as it was; otherwise the paths go through the delivery (deliverStep,
  // without Enter). Other files wait as tiles (FILES_KEY) and go with the next send.
  async attachFiles(address, paths, cx, { how = "drop", fromClipboard = false, via = null, started = Date.now() } = {}) {
    const a = agents().find(x => x.address === address), kind = kindOf(a);
    if (!a || !kind) return;
    const images = kind.imageKey ? paths.filter(f => IMAGE_FILE.test(f)) : [];
    const others = paths.filter(f => !images.includes(f));
    if (others.length) setFiles(address, [...new Set([...filesOf(address), ...others])]);
    if (images.length) {
      const pend = shared(PASTE_KEY);
      const base = pend?.terminal === address && this.pasting(address) ? pend.base : imageCount(promptText(address, kind.key));
      setShared(PASTE_KEY, { terminal: address, at: Date.now(), base, n: images.length, files: images.map(() => null) });
      if (fromClipboard && !others.length) run("terminal.paste");
      else this.deliver(a, images.map(f => `"${f}"`).join(" "), { how: "attach", noEnter: true });
      const dir = `${appHome()}/mods/chat-attach/.cache`, shown = [];
      await fsp.mkdir(dir, { recursive: true }).catch(() => {});
      for (const [i, f] of images.entries()) {
        const name = `paste-${Date.now()}-${i}${f.match(/\.[^.\\/]+$/)?.[0].toLowerCase() ?? ".png"}`;
        try { await fsp.writeFile(`${dir}/${name}`, await fsp.readFile(f)); shown.push(`mods/chat-attach/.cache/${name}`); } catch { shown.push(null); }
        // Each preview shows as soon as it's copied, not when the whole batch is.
        const now = shared(PASTE_KEY);
        if (now?.terminal === address) setShared(PASTE_KEY, { ...now, files: [...shown] });
      }
    } else {
      const pend = shared(PASTE_KEY);
      if (pend?.terminal === address) setShared(PASTE_KEY, null);
    }
    this.trail({ how, agent: address, images: images.length, files: others.length, via, ms: Date.now() - started }, cx);
    this.input.focus();
    cx.notify();
  }

  // The path of clip.exe, compiled from clip.cs on first use with .NET Framework's csc (on every
  // Windows); null where it can't be, and the paste falls back to PowerShell. Old previews go.
  async clipHelper() {
    const home = appHome(), cache = `${home}/mods/date-sim/.cache`, exe = `${cache}/${CLIP_EXE}`;
    const attach = `${home}/mods/chat-attach/.cache`;
    for (const n of await fsp.readdir(attach).catch(() => [])) {
      const m = n.match(/^paste-(\d+)\.png$/);
      if (m && Date.now() - Number(m[1]) > 3600e3) await fsp.unlink(`${attach}/${n}`).catch(() => {});
    }
    const winExe = exe.replace(/\//g, "\\");
    if (await fsp.exists(exe)) return winExe;
    const win = (await exec("powershell", ["-NoProfile", "-Command", "[Console]::Out.Write($env:WINDIR)"], { timeout: 10000 })).stdout.trim();
    if (!win) return null;
    await fsp.mkdir(cache, { recursive: true });
    const r = await exec(`${win}\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe`, ["-nologo", "-target:exe", `-out:${winExe}`,
      "-r:System.Windows.Forms.dll", "-r:System.Drawing.dll", `${home}/mods/date-sim/clip.cs`.replace(/\//g, "\\")], { timeout: 60000 });
    return r.code === 0 && await fsp.exists(exe) ? winExe : null;
  }

  // An image paste into this agent's prompt is still on its way (see PASTE_KEY).
  pasting(address) {
    const p = shared(PASTE_KEY);
    // Longer for a batch: the agent takes the images one by one (chat-attach waits as long).
    if (!address || !p || p.terminal !== address || Date.now() - p.at >= PASTE_WAIT_MS + 1500 * Math.max(0, (p.n ?? 1) - 1)) return false;
    // Landed: the prompt has more images than when it began (chat-attach clears it too, but only
    // for the terminal it shows).
    const kind = kindOf(agents().find(x => x.address === address));
    return imageCount(promptText(address, kind?.key ?? "claude")) < (p.base ?? 0) + (p.n ?? 1);
  }

  // The debug trail of the last sends, in .cast/send-debug.json (newest last, 10 kept).
  trail(entry, cx) {
    cx.spawn(async () => {
      const path = `${appHome()}/mods/date-sim/.cast/send-debug.json`;
      const old = await readTextFile(path).catch(() => null);
      let list = []; try { list = JSON.parse(old ?? "[]"); } catch {}
      list = [...list, { at: new Date().toISOString(), ...entry }].slice(-10);
      await writeTextFile(path, JSON.stringify(list, null, 1), old).catch(() => {});
    });
  }

  // What the Enter just pressed put into the text box, if anything: { before } when the text is
  // the earlier one plus a newline (and any indent after it) just before the cursor; else null.
  enterAdded() {
    const v = this.input.value();
    const before = this.typed.last !== v ? this.typed.last : this.typed.prev;
    const c = this.input.selected_range()?.start ?? v.length;
    const head = v.slice(0, c), m = head.match(/\n[ \t]*$/);
    if (!m || v.slice(0, c - m[0].length) + v.slice(c) !== before) return null;
    return { before };
  }

  send(cx) {
    const { a } = this.current();
    const text = this.input.value().trim(), q = quotes(a?.address);
    // Images waiting in her prompt go with the line, or alone (2026-12-13, at the person's
    // request: an image could only be sent with some text). One still being pasted is waited for.
    const kind = kindOf(a);
    const images = a && kind ? imageCount(promptText(a.address, kind.key)) : 0;
    const pasting = this.pasting(a?.address);
    const files = a ? filesOf(a.address) : [];
    if (!text && !q.length && !images && !pasting && !files.length) return;
    // Her question is waiting on its own screen (ask.by "keys", Claude Code): a line typed here
    // would land there. With one question it's your own answer ("Something else"); with more,
    // pick above first. (A question answered by message, ask.by "message", takes the line as is.)
    if (a?.status === "blocked" && this.ask && this.ask.by !== "message" && this.askFor === a.address) {
      if (!text) return;
      const ask = this.ask;
      if (ask.questions.length !== 1 || this.askPick?.sent) { notify({ title: "Answer her question first ♥", body: "Pick from the choices above, then send.", timeout: 4000 }); return; }
      this.input.set_value("");
      const pick = [{ one: null, many: new Set(), other: text }];
      this.askPick = { tid: ask.tid, sent: Date.now(), qs: pick.map(p => ({ ...p, open: true, input: null })) };
      this.keySteps.push(...this.answerKeys(ask, pick, a.address));
      this.trail({ how: "answer", agent: a.address, tid: ask.tid, typed: true }, cx);
      cx.notify();
      return;
    }
    this.input.set_value("");
    if (q.length) setQuotes(a?.address, []);
    if (files.length) setFiles(a.address, []);
    const attached = files.length ? `Attached: ${files.map(f => `"${f}"`).join(", ")}` : "";
    const coming = pasting ? Math.max(1, (shared(PASTE_KEY)?.n ?? 1) - Math.max(0, images - (shared(PASTE_KEY)?.base ?? 0))) : 0;
    this.sendText([...q.map(quoteMd), text, attached].filter(Boolean).join("\n\n"), cx, "enter", { images: images + coming, hold: pasting });
  }

  // Types the line into the agent's terminal at once: Herdr's own paste (the clipboard, put back
  // afterwards) and Enter, delivered by deliverStep. Not hc send: it waits for the terminal to go
  // quiet (~3 s), so it is only the fallback.
  // images: how many go with it (its bubble shows them as the log will, 🖼 each); with them the
  // text may be empty, and the delivery is an Enter. hold: an image is still being pasted, so the
  // line waits in this.held until it's in the prompt.
  sendText(text, cx, how, { images = 0, hold = false } = {}) {
    const { a } = this.current();
    const f = focused();
    const t = { how, text: text.slice(0, 60), images, hold, agent: a?.address ?? null, focused: f ? { terminal: f.terminal, shown: f.shown, pane: f.pane } : null };
    if ((!text && !images) || !a) { this.trail({ ...t, stopped: "no text or no agent" }, cx); return; }
    // An Enter alone isn't resent by hc send (it can't send one), so it isn't checked for.
    const p = { text: `${"🖼 ".repeat(images)}${showFiles(text)}`.trim(), line: text, at: Date.now(), agent: a.address, idle: Boolean(text) && !hold && a.status !== "working", failed: false };
    this.sending.push(p);
    this.pin = true;
    if (hold) this.held.push({ agent: a.address, text, track: p, how });
    else this.deliver(a, text, { track: p, how });
    this.input.focus();
    this.trail(t, cx);
    cx.notify();
  }

  // Types an agent's command (not a message: it isn't tracked as a send) into the agent's
  // terminal, as sendText does. then: "terminal" flips the view to the terminal after the Enter,
  // for a command that opens a picker.
  typeCommand(cmd, cx, then) {
    const { a } = this.current();
    if (!a) return;
    this.deliver(a, cmd, { then, how: "command" });
    this.trail({ how: "command", text: cmd, agent: a.address }, cx);
  }

  // Queues a line for the agent's terminal (deliverStep types it). track: the this.sending entry.
  // noEnter: only paste it (attached image paths), seen when the prompt has more images.
  // onDone(result): told how it ended (see delivered).
  deliver(a, text, { track = null, then = null, how = "send", noEnter = false, onDone = null } = {}) {
    const kind = kindOf(a);
    this.deliveries.push({ terminal: a.address, text, key: kind?.key ?? "claude", enterMs: kind?.enterMs ?? ENTER_MS,
      working: a.status === "working", track, then, how, noEnter, onDone });
  }

  // One step of the delivery under way, every DELIVER_TICK_MS (2026-12-13). The old send pasted
  // and pressed Enter blind; the paste often found the clipboard held by Windows' clipboard
  // history and pasted nothing, so 5 s later hc send (another ~3 s of waiting) sent it. Now the
  // agent's prompt is read from the screen (prompt.js) at each step:
  //   clip   the line onto the clipboard;
  //   paste  CLIP_SETTLE_MS later, once the clipboard reads back as the line, Herdr's paste (into
  //          the focused terminal: no pane.focus, which sent pastes astray, tested 2026-12-12);
  //   seen   the prompt shows the line (or Claude Code's "[Pasted text …]"); if it doesn't within
  //          PASTE_SEEN_MS, clip again, PASTE_TRIES times in all, then hc send;
  //   enter  the agent's enterMs after the paste (an Enter that lands with the paste is read as
  //          part of it); taken when the prompt no longer shows the line, else once more.
  // A terminal whose screen can't be read gets the old blind paste and Enter (and the 5 s check).
  // Each delivery is traced in send-debug.json ("delivered": result, ms, pastes, enters).
  deliverStep(cx) {
    let d = this.delivery;
    const now = Date.now();
    if (!d) {
      d = this.deliveries.shift();
      if (!d) return;
      this.delivery = d;
      Object.assign(d, { started: now, at: now, tries: 0, enters: 0, pasteAt: 0, enterAt: 0, pasted: null, step: "clip" });
      d.kept = this.restoreClip ? this.restoreClip.kept : cx.read_from_clipboard();
      this.restoreClip = null;
      // A word of the line to look for, without spaces (the prompt wraps it, and Claude Code
      // follows its ❯ with a no-break space).
      d.probe = squash(d.text.split("\n").find(l => l.trim()) ?? "").slice(0, 16);
      d.before = promptText(d.terminal, d.key);
      // Images alone (no text): nothing to paste, only Enter, and taken once the prompt lets go
      // of its [Image #N]. If they're not there (the paste never landed), there's nothing to send.
      if (!d.text) {
        d.imagesOnly = true; d.pasteAt = 0; d.step = "enter";
        if (d.before !== null && !this.holds(d, d.before)) return this.delivered(d, "no image", cx);
      }
      // Words left in the prompt that the line starts with: a view flip's handoff put them in the
      // box but didn't get them out of the prompt ("probe not seen", "probe stuck", "left over"),
      // so the paste went after them and the agent got the first word twice ("when when we…";
      // 2026-12-15, at the person's request: the bubble then never matched the log and stayed
      // under every reply). Keys take them out first (draft.js clearKeys: images stay). Checked
      // before the late paste below, whose 16-character probe a long leftover would pass, so
      // Enter would have sent only the leftover.
      else if (!d.noEnter && (d.left = this.leftover(d))) d.step = "unprefix";
      // An earlier try of this very line already sits in the prompt (a late paste): just send it.
      else if (!d.noEnter && d.before !== null && this.holds(d, d.before)) { d.pasted = d.before; d.step = "enter"; }
    }
    const prompt = () => promptText(d.terminal, d.key);
    switch (d.step) {
      case "unprefix": {
        // Take the leftover words out (keys once, then wait for the prompt to let go of them, at
        // most 3 rounds and 1.5 s), then paste the whole line as usual.
        if (!d.unprefixAt) {
          for (const k of clearKeys(d.left, d.key)) run("terminal.send_key", { keys: k, terminal: d.terminal });
          d.unprefixAt = now; d.unprefixPasses = (d.unprefixPasses ?? 0) + 1;
          return;
        }
        if (now - d.unprefixAt < 250) return;
        const still = this.leftover(d);
        if (still && d.unprefixPasses < 3 && now - d.at < 1500) { d.left = still; d.unprefixAt = 0; return; }
        this.trail({ how: "unprefix", agent: d.terminal, left: d.left.text.slice(0, 60), passes: d.unprefixPasses, still: still?.text?.slice(0, 60) ?? null }, cx);
        d.before = promptText(d.terminal, d.key);
        d.at = now; d.step = "clip";
        return;
      }
      case "clip":
        cx.write_to_clipboard(d.text);
        d.tries++; d.at = now; d.step = "paste";
        return;
      case "paste": {
        if (now - d.at < CLIP_SETTLE_MS) return;
        if (cx.read_from_clipboard() !== d.text) { if (now - d.at > 400) d.step = "clip"; return; }
        if (focused()?.terminal !== d.terminal) return this.delivered(d, "not focused", cx);
        // A paste that landed late, after this one was queued: don't paste the line twice.
        const p = d.tries > 1 ? prompt() : null;
        if (p !== null && this.holds(d, p)) {
          d.pasted = p;
          // A paste-only delivery never presses Enter, even on a retry (2026-12-13: a drop of 12
          // images was sent on its own, because this step went to "enter").
          if (d.noEnter) return this.delivered(d, "pasted", cx);
          d.step = "enter"; return;
        }
        run("terminal.paste");
        d.pasteAt = now; d.step = "seen";
        return;
      }
      case "seen": {
        const p = prompt();
        if (p === null) {
          if (d.noEnter) return this.delivered(d, "pasted blind", cx);
          if (now - d.pasteAt < d.enterMs) return;
          run("terminal.send_key", { keys: "enter", terminal: d.terminal });
          return this.delivered(d, "blind", cx);
        }
        if (this.holds(d, p) || (p !== d.before && now - d.pasteAt > 250)) {
          d.pasted = p;
          if (d.noEnter) return this.delivered(d, "pasted", cx);
          d.step = "enter"; return;
        }
        // Image paths take the agent a while to turn into [Image #N] (12 took over 0.45 s, and a
        // second paste would attach them twice): much longer before trying again.
        const seenMs = d.noEnter ? 2500 + 400 * (d.text.match(/"[^"]+"/g)?.length ?? 1)
          : d.working ? PASTE_SEEN_WORKING_MS : PASTE_SEEN_MS;
        if (now - d.pasteAt < seenMs) return;
        if (d.tries < PASTE_TRIES) { d.step = "clip"; return; }
        return this.delivered(d, "paste missed", cx);
      }
      case "enter":
        if (now - d.pasteAt < d.enterMs) return;
        run("terminal.send_key", { keys: "enter", terminal: d.terminal });
        d.enters++; d.enterAt = now; d.step = "taken";
        return;
      case "taken": {
        const p = prompt();
        if (p === null || !this.holds(d, p)) return this.delivered(d, "sent", cx);
        if (now - d.enterAt < ENTER_TAKEN_MS) return;
        if (d.enters < 2) { d.step = "enter"; return; }
        return this.delivered(d, "enter not taken", cx);
      }
    }
  }

  // The draft in the prompt (draft.js readDraft) when it is the start of this delivery's line but
  // not all of it: words left there that the line already has. null otherwise.
  leftover(d) {
    const r = promptRows(d.terminal, d.key), left = r ? readDraft(r.lines, r.cols) : null;
    if (!left || !/\S/.test(left.text) || left.pasted || knownPlaceholder(left.text, d.key)) return null;
    const line = squash(d.text), had = squash(left.text);
    return had.length < line.length && line.startsWith(had) ? left : null;
  }

  // The prompt shows this delivery's line (or a paste placeholder: Claude Code's "[Pasted text #n
  // +k lines]", Codex's "[Pasted Content …]").
  holds(d, p) {
    if (!p) return false;
    if (d.imagesOnly) return imageCount(p) > 0;
    if (d.noEnter && imageCount(p) > imageCount(d.before)) return true;
    if (/\[Pasted (text|Content)/i.test(p) && !/\[Pasted (text|Content)/i.test(d.before ?? "")) return true;
    return Boolean(d.probe) && squash(p).includes(d.probe);
  }

  // A delivery is over: put the person's clipboard back, and if the paste never showed, send the
  // line with hc send (addressed by name, so focus can't send it astray; ~3 s slower).
  delivered(d, result, cx) {
    this.delivery = null;
    this.restoreClip = { kept: d.kept, text: d.text, at: Date.now() };
    const p = d.track;
    if (result === "sent" && p) p.idle = false; // it's in: no 5 s check
    if (result === "no image" && p) this.sending = this.sending.filter(x => x !== p);
    try { d.onDone?.(result); } catch { /* the delivery is over either way */ }
    if (d.then === "terminal" && (result === "sent" || result === "blind")) { this.viewByUs = Date.now(); setShared(VIEW_KEY, "terminal"); }
    this.trail({ how: "delivered", of: d.how, result, ms: Date.now() - d.started, pastes: d.tries, enters: d.enters,
      agent: d.terminal, text: d.text.slice(0, 60), ...(result === "sent" ? {} : { prompt: (d.pasted ?? d.before ?? "").slice(0, 120) }) }, cx);
    if (result !== "paste missed" && result !== "not focused") return;
    if (d.noEnter) { const pend = shared(PASTE_KEY); if (pend?.terminal === d.terminal) setShared(PASTE_KEY, null); return; } // hc send would press Enter
    if (p) { this.resend(p, cx); return; }
    cx.spawn(async () => { await exec("hc", ["send", d.terminal, d.text], { timeout: 90000 }).catch(() => null); });
  }

  // Hover actions on her last reply (2026-12-12, at the person's request), what the agent can do
  // with a conversation at its end (its kind's fork and rewind, kinds.js): fork it into a new
  // session (Claude Code: claude --resume <id> --fork-session; Codex: codex fork <id>; in a new
  // tab of the same space and folder), copy the reply, or rewind (Claude Code's /rewind, Codex's
  // Esc Esc), answered in the terminal view. Not while she's working.
  lastActions(a, it, P) {
    const kind = kindOf(a), sid = this.session;
    const on = this.hoverLast;
    const act = (id, label, tip, fn) => h_flex().id(`dlg-last-${id}`).h(24).px(10).gap(5).items_center().rounded(12).cursor_pointer()
      .bg("#00000033").border_1().border_color(`${P.border}88`).text_size(11.5).font_semibold().text_color(P.soft)
      .hover(s => s.bg(P.bubble).text_color(P.bubbleText)).tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); if (this.hoverLast) fn(cx); })
      .child(label);
    const copied = Date.now() - (this.copiedAt ?? 0) < 1500;
    const rewind = kind?.rewind;
    return h_flex().h(26).gap(8).items_center().opacity(on ? 1 : 0)
      .when(Boolean(sid && kind?.fork), el => el.child(act("fork", "⑂ Fork chat from here", `Start a new ${kind.name} session from this point, in a new tab; this chat stays as it is`, () => {
        const sp = appAgents().find(x => x.address === a.address);
        const space = spaces().find(s => s.id === sp?.space);
        const base = knownOn(space?.machine).find(x => x.key === kind.key)?.run ?? [kind.key];
        run("tab.new", { space: sp?.space, folder: a.cwd ?? undefined, argv: kind.fork(base, sid) });
      })))
      .child(act("copy", copied ? "✓ Copied" : "⧉ Copy", "Copy this reply", cx => { cx.write_to_clipboard(it.text); this.copiedAt = Date.now(); cx.notify(); }))
      .when(Boolean(rewind), el => el.child(act("rewind", "↺ Rewind…", `${rewind.tip} (shows the terminal; the Dialogue word brings this view back)`, cx => {
        if (rewind.command) return this.typeCommand(rewind.command, cx, "terminal");
        // Keys, a moment apart (a second Esc that lands with the first can read as one), then the terminal.
        this.keySteps.push(...rewind.keys.map(k => ({ terminal: a.address, key: k, wait: 300 })), { view: "terminal" });
        this.trail({ how: "rewind keys", agent: a.address, keys: rewind.keys }, cx);
      })));
  }

  // One read-only Editor per fenced code block of her lines, kept by "at|n|code"; made here (not
  // in render, where states can't be made), freed when its line is gone.
  makeCode(items) {
    this.codeStates ??= new Map();
    const keep = new Set();
    for (const it of items) {
      if (it.kind !== "her" && it.kind !== "ask") continue;
      splitCode(it.text).forEach((seg, n) => {
        if (seg.code === undefined) return;
        const key = `${it.at}|${n}|${seg.code}`;
        keep.add(key);
        if (!this.codeStates.has(key)) this.codeStates.set(key, EditorState.new({ value: seg.code, language: CODE_LANG[seg.lang] ?? (seg.lang || "txt"),
          readonly: true, line_numbers: false, folding: false, soft_wrap: false, syntax: CODE_SYNTAX }));
      });
    }
    for (const [key, st] of this.codeStates) if (!keep.has(key)) { st.release(); this.codeStates.delete(key); }
  }

  // A send that didn't arrive, again through hc send: slower (it waits for the terminal to go
  // quiet) but addressed to the agent's terminal by name, so focus can't send it astray.
  resend(p, cx) {
    p.failed = false; p.idle = false; p.at = Date.now();
    this.pin = true;
    cx.notify();
    cx.spawn(async cx => {
      let r = null;
      // An images-only send is an Enter: hc send can't send one, so the key goes to the terminal.
      const line = p.line ?? p.text;
      if (!line) { run("terminal.send_key", { keys: "enter", terminal: p.agent }); this.trail({ how: "resend", agent: p.agent, enter: true }, cx); return; }
      try { r = await exec("hc", ["send", p.agent, line], { timeout: 90000 }); } catch (e) { r = { code: -1, stderr: String(e?.message ?? e) }; }
      this.trail({ how: "resend", text: p.text.slice(0, 60), agent: p.agent, code: r?.code, err: (r?.stderr ?? "").slice(0, 200) }, cx);
      if (r?.code !== 0) { p.failed = true; cx.notify(); }
    });
  }

  dialogue(cx) {
    const { a, c } = this.current();
    if (a && (a.status === "done" || a.status === "blocked") && !checking()) markSeen(a);
    if (a) {
      const key = `${a.address}|${a.turn}|${a.status}|${a.topic}`;
      if (key !== this.loadKey) { this.loadKey = key; cx.spawn(async cx => this.read(a, cx)); }
    }
    // Shown again, or another agent picked (picking one focuses its hidden terminal): the
    // keyboard comes back to the typing field, and the newest line is shown.
    if (dialogueFocus.wanted || a?.address !== this.focusedFor) {
      dialogueFocus.wanted = false;
      this.focusedFor = a?.address;
      this.pin = true;
      cx.spawn(async () => { this.swapDraft(a?.address ?? null); this.input.focus(); });
    }
    // A question answered by your next message (Codex) is logged as it's asked: while its choice
    // card shows (askCard, at the end), the card stands in for its line.
    const askShown = Boolean(a && talks(a) && this.askFor === a.address && this.ask
      && (this.ask.by === "message" ? a.status !== "working" : a.status === "blocked"));
    const lines = (this.linesFor === a?.address ? this.lines : []).filter(it => !(askShown && it.kind === "ask" && it.tid === this.ask.tid));
    const name = a ? c.name : "";
    const font = fontPref(), fs = font.size, lh = px => `${Math.round(px * 1.8)}px`;
    // Selected text, as the text views report it: { id, text }; a menu offers it for the message it's in.
    const selectable = (tv, id) => tv.selectable(true).on_selection_change((sel, _cx) => {
      if (sel?.text) this.sel = { id, text: sel.text };
      else if (this.sel?.id === id) this.sel = null;
    });
    // Markdown with its block quotes drawn as a bar and a tint. look: { text, quote, bar, tint }.
    // Each paragraph, list item and quote is its own text view, and a right-click on one notes its
    // words (this.clicked) for the message's menu, so "Quote this" quotes that part.
    const tv = (text, pid, color, words) => div().id(`${pid}-hit`)
      .on_mouse_down("right", () => { this.clicked = { id: pid, text: words }; })
      .child(selectable(TextView.markdown(pid, text).text_color(color), pid));
    const withQuotes = (md, id, look) => v_flex().children(splitQuote(md).flatMap((p, k) => p.quote !== undefined
      ? [div().mt(k ? 10 : 0).pl(12).pr(10).py(4).rounded(6).border_l_4().border_color(look.bar).bg(look.tint)
          .child(tv(p.quote, `${id}-q${k}`, look.quote, p.quote))]
      : blocksOf(p.md).map((b, j, all) => div().when(k > 0 || j > 0, el => el.mt(b.li && all[j - 1]?.li ? 2 : 10))
          .child(tv(b.md, `${id}-p${k}-${j}`, look.text, b.li ? b.md.replace(LIST_ITEM, "") : b.md)))));
    const P = palette();
    const HER = { text: P.text, quote: "#ffffff", bar: P.border, tint: P.herTint };
    const YOU = { text: P.bubbleText, quote: P.quoteText, bar: P.accent, tint: P.quoteTint };
    const menuFor = (it, prefix) => (_e, cx) => {
      cx.stop_propagation();
      const sel = this.sel?.id?.startsWith(prefix) ? this.sel.text : "";
      // The paragraph or list item under the pointer (its text view's handler runs first).
      const part = this.clicked?.id?.startsWith(prefix) ? this.clicked.text : "";
      this.clicked = null;
      const pick = sel || part;
      const items = [
        ...(sel ? [{ icon: "⧉", label: "Copy", act: "copy", arg: sel }] : []),
        ...(!sel && part && part !== it.text ? [{ icon: "⧉", label: "Copy this part", act: "copy", arg: part }] : []),
        { icon: "⧉", label: "Copy whole message", act: "copy", arg: it.text },
        { icon: "❝", label: sel ? "Quote selection" : "Quote this", act: "quote", arg: pick || it.text, agent: a?.address },
        ...(pick && pick !== it.text ? [{ icon: "❝", label: "Quote whole message", act: "quote", arg: it.text, agent: a?.address }] : []),
        ...linksIn(it.text).map(u => ({ icon: "↗", label: `Open ${u.replace(/^https?:\/\//, "")}`, act: "open", arg: u })),
      ];
      openCtx(items);
    };
    // Her last reply gets the hover actions (lastActions), once she has finished.
    let lastHer = -1;
    if (a && a.status !== "working" && talks(a)) for (let k = lines.length - 1; k >= 0; k--) if (lines[k].kind === "her") { lastHer = k; break; }
    const row = (it, i) => {
      if (it.kind === "you") return h_flex().id(`dlg-row-${i}`).w_full().justify_end().on_mouse_down("right", menuFor(it, `dlg-you-${i}-`)).child(
        div().max_w(Math.round(fs * 38)).px(13).py(6).rounded(14).bg(P.bubble).border_2().border_color(P.bubbleBorder)
          .text_size(fs - 1).line_height(lh(fs - 1)).font_medium().text_color(P.bubbleText)
          .child(withQuotes(it.text, `dlg-you-${i}-${it.at}`, YOU)));
      if (it.kind === "act") return div().pl(2).text_size(fs - 2.5).text_color(P.dim).opacity(0.75).child(`♥ ${name} ${it.text}`);
      // Smaller, airier text across the box's full width: 15 px text was too dense.
      return v_flex().id(`dlg-row-${i}`).gap(2).on_mouse_down("right", menuFor(it, `dlg-${i}-${it.at}-`))
        .when(it.kind === "ask", el => el.child(div().text_size(11).font_semibold().text_color("#ffd27a").child(`${name} asked you…`)))
        .child(v_flex().gap(10).text_size(fs).line_height(lh(fs)).text_color(P.text)
          .children(splitCode(it.text).map((seg, n) => {
            if (seg.code === undefined) return withQuotes(seg.md, `dlg-${i}-${it.at}-${n}`, HER);
            const st = this.codeStates?.get(`${it.at}|${n}|${seg.code}`);
            const cs = Math.max(11, fs - 1.5), rows = seg.code.split("\n").length, L = Math.round(cs * 1.6);
            return v_flex().id(`dlg-${i}-${it.at}-${n}-code`).w_full().rounded(10).overflow_hidden().bg(P.code).border_1().border_color(`${P.border}44`)
              .on_mouse_down("right", () => { this.clicked = { id: `dlg-${i}-${it.at}-${n}`, text: `\`\`\`${seg.lang}\n${seg.code}\n\`\`\`` }; })
              .child(h_flex().h(24).px(12).items_center().justify_between().bg(P.codeHead)
                .child(div().text_size(11).font_semibold().text_color(P.codeLabel).child(seg.lang || "code"))
                .child(h_flex().gap(14).items_center()
                  .when(RUNNABLE.has(seg.lang), el => el.child(div().id(`dlg-run-${i}-${n}`).text_size(11).text_color(P.dim).cursor_pointer().hover(x => x.text_color("#ffffff"))
                    .on_click(() => { runInPowerShell(seg.code, a?.cwd ?? ""); }).child("▶ run")))
                  .when(RUNNABLE.has(seg.lang), el => el.child(div().id(`dlg-admin-${i}-${n}`).text_size(11).text_color(P.dim).cursor_pointer().hover(x => x.text_color("#ffffff"))
                    .on_click(() => { runInPowerShell(seg.code, a?.cwd ?? "", true); }).child("▶ admin")))
                  .child(div().id(`dlg-copy-${i}-${n}`).text_size(11).text_color(P.dim).cursor_pointer().hover(x => x.text_color("#ffffff"))
                    .on_click((_e, cx) => cx.write_to_clipboard(seg.code)).child("copy"))))
              .child(st
                ? div().px(6).py(4).line_height(`${L}px`).child(Editor.new(st).font_family(settings().font_family).text_size(cs).line_height(`${L}px`).w_full().h(rows * L + 22))
                : div().px(12).py(8).font_family(settings().font_family).text_size(cs).line_height(`${L}px`).text_color("#fff7fb").child(seg.code));
          })))
        .children(inlineImages(it.text, `dlg-${i}-${it.at}`, Math.max(200, Math.min(720, (this.dlgW ?? 900) - 40)), cx, a?.cwd))
        .when(it.kind === "ask" && Boolean(it.answers), el => el.child(h_flex().flex_wrap().justify_end().gap(8).mt(6)
          .children(it.answers === "cancelled" ? [div().text_size(fs - 2).italic().text_color(P.dim).child("(you skipped it)")]
            : Object.values(it.answers).map((ans, n) => div().px(12).py(4).rounded(14).bg(P.bubble).border_2().border_color(P.bubbleBorder)
              .text_size(fs - 1).font_medium().text_color(P.bubbleText).child(`♥ ${ans}`)))))
        .when(i === lastHer, el => el
          .on_hover((over, cx) => { if (this.hoverLast !== over) { this.hoverLast = over; cx.notify(); } })
          .child(this.lastActions(a, it, P)));
    };
    const empty = !a ? "No one's here yet… press + to invite someone ♥"
      : !talks(a) ? "This one only talks in the terminal."
      : this.found === false ? "Say something and your conversation will appear here ♥" : "";
    // The scroll area's direct children: the lines, then an empty row to reveal for "the end".
    // Markdown is measured after the frame that first shows it, so each line asks again for the
    // end when its size settles, while the newest line is pinned.
    const toEnd = () => { if (this.pin) this.scroll.scroll_to_item(kids.length - 1); };
    // Only this agent's sends on their way: each is to one agent, not every chat.
    const mine = this.sending.filter(p => p.agent === a?.address);
    const kids = [
      ...(empty && !lines.length ? [div().text_size(15).text_color(P.soft).child(empty)] : []),
      ...lines.map(row),
      ...mine.map((p, i) => !p.failed ? row({ kind: "you", text: p.text, at: `sending-${i}` }, 1000 + i)
        : v_flex().w_full().items_end().gap(4)
          .child(div().max_w(560).px(14).py(7).rounded(14).bg(P.bubble).border_2().border_color("#ffb347").opacity(0.75)
            .text_size(14).font_medium().text_color(P.bubbleText).child(p.text))
          .child(div().id(`dlg-retry-${i}`).h(24).px(10).flex().items_center().rounded(12).cursor_pointer()
            .bg("#ffd27a").border_2().border_color("#ffffff").text_size(11.5).font_bold().text_color("#7a3d00")
            .hover(st => st.bg("#ffe2a0"))
            .on_click((_e, cx) => this.resend(p, cx))
            .child("Didn't send: click to try again"))),
      ...(a?.status === "working" ? [h_flex().gap(8).items_center().text_size(13).text_color(P.dim)
        .child(div().min_w(40).frames(MOOD.working.frames, MOOD.working.ms).child(MOOD.working.frames[0]))
        .child(`${name} is thinking…`)] : []),
      // Waiting on you: her question as choices, or a way to the terminal for what only it can answer.
      // A question on its own screen (ask.by "keys") waits while she's blocked; one answered by
      // your next message ("message", Codex) waits until she's working again.
      // An approval prompt read from her screen pops up as a modal; the chat gets a row (approvalRow).
      ...(askShown ? [this.askCard(a, name, P, fs, lh)]
        : a?.status === "blocked" && talks(a) && this.askChecked === `${a.address}|${a.since}`
          ? [this.approval?.for === `${a.address}|${a.since}` ? this.approvalRow(a, name, P) : this.needsTerminal(name, P)] : []),
    ].map((k, i) => k.on_size_change((size, cx) => {
      const h = size.height / (Number(settings().zoom) || 1); // window px to scroll px
      // A row that changed height redraws, so dlgTop sizes the top spacer from the new heights
      // (a short conversation stays at the bottom, also right after switching agents).
      if (Math.abs(h - (this.kidH[i] ?? -1)) > 0.5) { this.kidH[i] = h; cx?.notify(); }
      toEnd();
    }));
    const topPad = this.dlgTop(kids.length);
    kids.push(div().h(1).flex_none());
    // The top spacer (see dlgTop): a child, not padding. As padding, the scroll area counted it
    // again past the end, so it scrolled on into empty space and was never "at the end".
    kids.unshift(div().h(topPad).flex_none());
    // Your messages, sent or on their way, oldest first, with their index among the scroll area's children.
    const first = empty && !lines.length ? 1 : 0;
    this.yours = !a ? [] : [
      ...lines.flatMap((it, i) => it.kind === "you" ? [{ index: first + i, text: it.text }] : []),
      ...mine.map((p, j) => ({ index: first + lines.length + j, text: p.text })),
    ];
    this.yoursFor = a?.address ?? null;
    toEnd();
    return v_flex().id("dialogue").size_full().px(26).pt(18).pb(10).gap(10)
      .when(Boolean(font.family), el => el.font_family(font.family))
      .on_mouse_down("left", () => this.input.focus())
      // The shown part of the dialogue: it clips "dlg-scroll", which is DLG_VIEW tall whatever
      // this is (see dlgTop), so growing or shrinking the box never moves the text.
      .child(div().relative().flex_1().min_h(0).overflow_hidden()
        .on_size_change((size, cx) => {
          const h = size.height / (Number(settings().zoom) || 1);
          if (Math.abs(h - (this.visH ?? 0)) < 1) return;
          this.visH = h;
          if (h < (this.vMin ?? Infinity) - 1) { this.vMin = Math.max(60, h); cx.notify(); }
        })
        .child(v_flex().id("dlg-scroll").absolute().left(0).right(0).bottom(0).h(DLG_VIEW).gap(20).overflow_y_scroll().track_scroll(this.scroll)
        // A wheel scroll away from the end lets go of the newest line; back at the end takes it again.
        .on_scroll_wheel((_e, cx) => cx.timer.after(30, cx => {
          const end = this.atBottom();
          if (end !== this.pin) { this.pin = end; cx.notify(); }
        }))
        .children(kids))
        .when(!this.pin, el => el.child(div().id("dlg-down").absolute().right(4).bottom(6).h(30).px(14).flex().items_center()
          .rounded(15).cursor_pointer().bg(P.bubble).border_2().border_color(P.bubbleBorder).text_size(12.5).font_semibold().text_color(P.bubbleText)
          .hover(st => st.bg("#ffffff"))
          .on_click((_e, cx) => { this.pin = true; cx.notify(); })
          .child("↓ Latest"))))
      // Quotes waiting to go out with the next message, as block quotes before it.
      .when(quotes(a?.address).length > 0, el => el.child(v_flex().flex_none().gap(6)
        .children(quotes(a?.address).map((q, n) => h_flex().id(`dlg-quote-${n}`).gap(8).items_start().pl(10).pr(6).py(4).rounded(8)
          .bg("#00000022").border_l_4().border_color(P.border)
          .child(div().flex_1().min_w(0).max_h(Math.round((fs - 1.5) * 1.6) * 2).overflow_hidden().text_size(fs - 1.5)
            .line_height(`${Math.round((fs - 1.5) * 1.6)}px`).italic().text_color(P.soft).child(q))
          .child(div().id(`dlg-unquote-${n}`).px(4).text_size(14).font_bold().text_color(P.dim).cursor_pointer()
            .hover(st => st.text_color("#ffffff")).on_click(() => setQuotes(a?.address, quotes(a?.address).filter((_q, m) => m !== n))).child("×"))))))
      .child(h_flex().flex_none().gap(10).items_end()
        // Deep pink with white text: Herdr draws the typing line in the theme's near-white and it can't be recoloured, so it vanished on a pale box.
        .child(div().flex_1().min_w(0).min_h(36).px(10).py(6).flex().items_center().rounded(18).bg(P.input).border_2().border_color(P.border)
          .text_size(14).text_color("#ffffff")
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            const v = this.input.value(), r = this.input.selected_range(), picked = r && r.end > r.start ? v.slice(r.start, r.end) : "";
            openCtx([
              { icon: "⎘", label: "Paste", act: "paste" },
              ...(picked ? [{ icon: "✂", label: "Cut", act: "cut", arg: picked }, { icon: "⧉", label: "Copy", act: "copy", arg: picked }] : []),
              { icon: "▭", label: "Select all", act: "selectall" },
              ...(quotes(a?.address).length ? [{ icon: "×", label: "Remove quotes", act: "clearquotes", agent: a?.address }] : []),
            ]);
          })
          .child(Textarea.new(this.input).w_full()))
        .child(div().id("dlg-send").h(36).px(16).flex().items_center().rounded(18).cursor_pointer()
          .bg(P.accent).border_2().border_color("#ffffff").text_size(13).font_semibold().text_color("#ffffff")
          .when(Boolean(font.family), el => el.font_family(font.family))
          .hover(st => st.bg(P.accentHover)).on_click((_e, cx) => this.send(cx)).child("Send ♥")));
  }

  // ---------- phone: the flip phone and its notifications ----------
  initPhone(cx) {
    this.prev = null; // address -> status at the last render, to see a reply land
    this.pops = []; // { address, at }: dialogue boxes on screen, newest last
    this.open = false; // showing the list of messages
    this.snips = {}; // "address|turn" -> the reply's first words
    this.asked = new Set();
    this.phoneW = 434;
    // Pops slide in, wait and fade: redraw while one is moving, and drop it when its time is up.
    if (!checking()) cx.timer.every(40, cx => {
      const now = Date.now(), n = this.pops.length;
      this.pops = this.pops.filter(p => now - p.at < POP_MS);
      if (n !== this.pops.length || this.pops.some(p => now - p.at < POP_IN || now - p.at > POP_MS - POP_OUT)) cx.notify();
    });
  }

  // The first words of an agent's newest reply (or question), from its log.
  async snippet(x, key, cx) {
    try {
      if (!talks(x)) return;
      const args = JSON.stringify({ terminal: x.address, agent: kindOf(x)?.key ?? "", cwd: x.cwd ?? "", title: x.topic ?? "", max: 6 });
      const r = await exec("node", [`${appHome()}/mods/date-sim/dialogue.cjs`, encodeURIComponent(args)], { timeout: 15000 });
      const items = JSON.parse(r.stdout || "{}").items ?? [];
      const last = [...items].reverse().find(i => i.kind === "her" || i.kind === "ask");
      if (last) { this.snips[key] = plain(last.text); cx.notify(); }
    } catch { /* the box says something generic instead */ }
  }

  phone(cx) {
    const list = agents();
    const { a: shown } = this.current();
    const now = Date.now();
    const news = unseenNews;
    // A reply landing (or a question): pop a box, unless that agent is the one on screen.
    if (this.prev) for (const x of list) {
      const was = this.prev[x.address];
      if (was !== undefined && was !== x.status && news(x) && x.address !== shown?.address) {
        this.pops = [...this.pops.filter(p => p.address !== x.address), { address: x.address, at: now }].slice(-3);
      }
    }
    this.prev = Object.fromEntries(list.map(x => [x.address, x.status]));
    const unread = list.filter(news);
    this.pops = this.pops.filter(p => unread.some(x => x.address === p.address));
    for (const x of unread) {
      const key = `${x.address}|${x.turn}`;
      if (!this.asked.has(key) && !checking()) { this.asked.add(key); cx.spawn(async cx => this.snippet(x, key, cx)); }
    }
    const go = (x, cx) => { this.open = false; this.pops = this.pops.filter(p => p.address !== x.address); run("agent.focus", { terminal: x.address }); cx.notify(); };
    const W = Math.max(200, Math.min(330, this.phoneW - 40));
    const says = x => this.snips[`${x.address}|${x.turn}`] ?? (x.status === "blocked" ? "Um… I need your answer on something." : "I finished! Come see ♥");

    // A dialogue box in the visual-novel style: polka dots, a name tab, the words, a blinking ▼.
    const box = (x, p) => {
      const ch = characterFor(x.address);
      const age = p ? now - p.at : POP_IN;
      const t = Math.min(1, age / POP_IN), ease = 1 - (1 - t) * (1 - t);
      const fade = p ? Math.max(0, Math.min(1, (POP_MS - age) / POP_OUT)) : 1;
      return div().id(`pop-${x.address}`).relative().w(W).pt(13).cursor_pointer()
        .top(Math.round((1 - ease) * 22)).opacity(Math.min(ease, fade))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => go(x, cx))
        .child(div().relative().w_full().rounded(16).border_3().border_color(PINK).overflow_hidden().bg("#fff7fb")
          .child(image("mods/date-sim/art/dots.svg").absolute().top(0).left(0).size_full())
          .child(h_flex().relative().gap(10).items_start().pl(12).pr(14).pt(14).pb(16)
            .child(face(ch, 40, PINK, lookOf(ch, x.address)))
            .child(v_flex().flex_1().min_w(0).gap(2)
              .when(Boolean(x.topic), el => el.child(div().truncate().text_size(10.5).font_semibold().text_color("#c06a9c").child(`♥ ${x.topic}`)))
              .child(div().text_size(13.5).line_height("19px").text_color(INK).child(says(x)))))
          .child(div().absolute().right(10).bottom(3).text_size(11).text_color("#e0559b").loop("opacity", { from: 0.15, to: 1, period: 900 }).child("▼")))
        .child(h_flex().absolute().top(0).left(16).h(26).px(12).gap(6).items_center().rounded(13).bg(PINK).border_2().border_color("#ffffff")
          .child(div().text_size(13).font_bold().text_color(PLUM).child(ch.name))
          .when(x.status === "blocked", el => el.child(div().px(6).h(16).flex().items_center().rounded(8).bg("#ffd27a").text_size(10).font_bold().text_color("#7a3d00").child("needs you!"))));
    };

    const closed = div().id("phone").relative().w(84).h(114).cursor_pointer()
      .when(this.pops.length > 0, el => el.loop("left", { from: -2, to: 2, period: 140 }))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { this.open = !this.open; this.pops = []; cx.notify(); })
      .child(image("mods/date-sim/art/phone.svg").size_full())
      .when(unread.length > 0, el => el.child(div().absolute().top(4).right(0).min_w(22).h(22).px(5).flex().items_center().justify_center()
        .rounded(11).bg("#e0559b").border_2().border_color("#ffffff").text_size(11.5).font_bold().text_color("#ffffff").child(String(unread.length))));
    return v_flex().id("phone-corner").size_full().justify_end().items_end().pr(18).pb(4).gap(12)
      .on_size_change((size, cx) => {
        const w = size.width / (Number(settings().zoom) || 1);
        if (Math.abs(w - this.phoneW) > 2) { this.phoneW = w; cx.notify(); }
      })
      .when(!this.open, el => el.children(this.pops.map(p => box(list.find(x => x.address === p.address), p))))
      // Open: every agent with news, as the same dialogue boxes, scrolling if they don't fit.
      .when(this.open, el => el.child(v_flex().id("phone-list").max_h_full().min_h(0).overflow_y_scroll().items_end().gap(12)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .when(!unread.length, l => l.child(div().px(16).py(10).rounded(16).bg("#fff7fb").border_3().border_color(PINK)
          .text_size(13).font_semibold().text_color("#c06a9c").child("No new messages… ♥")))
        .children(unread.map(x => box(x, null)))))
      .child(closed);
  }

  // ---------- ctx: a right-click menu in the dialogue ----------
  ctxMenu(cx) {
    const p = props() ?? {}, items = Array.isArray(p.items) ? p.items : [];
    const close = () => closeOverlay(p.overlay);
    const input = () => DIALOGUE.view?.input;
    // Quotes belong to the agent the menu was opened for (else the one the dialogue shows).
    const who = it => it.agent ?? DIALOGUE.view?.focusedFor ?? null;
    const act = (it, cx) => {
      if (it.act === "copy") { cx.write_to_clipboard(String(it.arg ?? "")); close(); }
      else if (it.act === "quote") { setQuotes(who(it), [...quotes(who(it)), String(it.arg ?? "")]); input()?.focus(); close(); }
      else if (it.act === "paste") { const t = cx.read_from_clipboard(); if (t) input()?.replace(t); input()?.focus(); close(); }
      else if (it.act === "cut") { cx.write_to_clipboard(String(it.arg ?? "")); input()?.replace(""); input()?.focus(); close(); }
      else if (it.act === "selectall") { const v = input()?.value() ?? ""; input()?.set_selected_range({ start: 0, end: v.length }); input()?.focus(); close(); }
      else if (it.act === "clearquotes") { setQuotes(who(it), []); close(); }
      // Herdr's own close, as the sidebar's space menu runs it: Herdr asks first when it should.
      else if (it.act === "closespace") { close(); run("space.close", { id: String(it.arg ?? "") }); }
      else if (it.act === "open") cx.spawn(async () => {
        // Windows: explorer hands a URL to the default browser (and exits 1 even then); elsewhere open / xdg-open.
        const url = String(it.arg ?? "");
        await exec("explorer", [url]).catch(() => exec("open", [url])).catch(() => exec("xdg-open", [url])).catch(() => null);
        close();
      });
      else close();
    };
    return v_flex().id("ctx-menu").size_full().p(6).gap(2).bg("#fff7fb").border_2().border_color("#f7a8cb").rounded(12)
      .children(items.map((it, n) => h_flex().id(`ctx-${n}`).h(30).px(10).gap(8).items_center().rounded(8).cursor_pointer()
        .hover(st => st.bg("#ffe3f0")).on_click((_e, cx) => act(it, cx))
        .child(div().w(14).text_size(12).text_color("#e0559b").child(it.icon ?? ""))
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().text_color("#5a3a52").child(it.label))));
  }

  // ---------- the chat box's colours, in the "Aa Text" popup ----------
  colorPicker() {
    const cur = palPref();
    const preview = this.hueNow ?? cur.h;
    const swatch = p => {
      const pal = palette(p), on = p.h === cur.h && Boolean(p.dark) === cur.dark;
      return v_flex().id(`pal-${p.name}`).w(30).items_center().gap(2).cursor_pointer()
        .tooltip(p.name).on_click((_e, cx) => { this.hueNow = null; this.hue?.set_value(p.h); setPalette({ h: p.h, dark: Boolean(p.dark) }, cx); })
        .child(div().size(26).rounded_full().bg(pal.box).border_3().border_color(on ? "#5a3a52" : pal.border));
    };
    const rainbow = Array.from({ length: 24 }, (_x, k) => hsl(k * 15, 70, 60));
    return v_flex().gap(8)
      .child(h_flex().items_center().justify_between()
        .child(div().text_size(13).font_bold().text_color("#a83a78").child("♥ Chat box colours"))
        .child(div().id("pal-dark").h(24).px(10).flex().items_center().rounded(12).cursor_pointer()
          .bg(cur.dark ? "#5a3a52" : "#fff5fa").border_2().border_color("#f7a8cb").text_size(11.5).font_semibold()
          .text_color(cur.dark ? "#ffffff" : "#d94b91").on_click((_e, cx) => setPalette({ h: cur.h, dark: !cur.dark }, cx))
          .child(cur.dark ? "☾ Midnight" : "☀ Sweet")))
      .child(h_flex().gap(4).justify_between().children(PAL_PRESETS.map(swatch)))
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(11.5).font_semibold().text_color("#a83a78").child("Hue"))
        .child(div().flex_1().when(Boolean(this.hue), el => el.child(Slider.new(this.hue).child(
          SliderTrack.new(this.hue).flex().items_center().h(22).w_full().child(
            SliderIndicator.new(this.hue).relative().w_full().h(8).rounded(4)
              .child(h_flex().absolute().top(0).left(0).size_full().rounded(4).overflow_hidden().children(rainbow.map(c => div().flex_1().h_full().bg(c))))
              .child(SliderThumb.new(this.hue).size(18).rounded(9).bg(hsl(preview, 70, 60)).border_2().border_color("#ffffff").ml(-9)))))))
        .child(div().size(18).rounded(9).bg(palette({ h: preview, dark: cur.dark }).box).border_2().border_color("#f7a8cb")));
  }

  // ---------- fonts: the "Aa Text" popup ----------
  fontPicker(cx) {
    const pref = fontPref();
    const have = checking() ? [] : fonts();
    const q = (this.fontSearch?.value() ?? "").trim().toLowerCase();
    const picks = FONT_PICKS.filter(f => have.includes(f));
    const rest = [...new Set(have)].filter(f => !picks.includes(f) && !f.startsWith("@")).sort((x, y) => x.localeCompare(y));
    const list = q ? ["", ...picks, ...rest].filter(f => (f || "default").toLowerCase().includes(q)) : ["", ...picks, ...rest];
    const i = FONT_SIZES.indexOf(pref.size);
    const step = (id, label, to) => div().id(id).size(30).flex().items_center().justify_center().rounded(15).cursor_pointer()
      .bg(to === null ? "#fff5fa66" : "#fff5fa").border_2().border_color("#f7a8cb").text_size(13).font_bold().text_color("#d94b91")
      .when(to !== null, el => el.hover(st => st.bg("#ffffff")).on_click(() => setFontPref({ size: to })))
      .child(label);
    const item = f => {
      const on = f === pref.family;
      return h_flex().id(`font-${f || "default"}`).h(30).px(10).gap(8).items_center().rounded(10).cursor_pointer()
        .when(on, el => el.bg("#ffd0e6")).hover(st => st.bg("#fff0f7"))
        .on_click(() => setFontPref({ family: f }))
        .child(div().w(12).text_size(11).text_color("#e0559b").child(on ? "♥" : ""))
        .child(div().flex_1().min_w(0).truncate().text_size(14).text_color("#5a3a52").when(Boolean(f), el => el.font_family(f))
          .child(f || "Herdr's font"));
    };
    return v_flex().id("font-picker").size_full().bg("#fff7fb").p(10).gap(8)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(13).font_bold().text_color("#a83a78").child("♥ Text size"))
        .child(step("font-smaller", "A−", i > 0 ? FONT_SIZES[i - 1] : null))
        .child(div().w(36).text_center().text_size(12.5).font_semibold().text_color("#a83a78").child(`${pref.size}px`))
        .child(step("font-bigger", "A+", i < FONT_SIZES.length - 1 ? FONT_SIZES[i + 1] : null)))
      .child(this.colorPicker())
      .child(div().pt(4).text_size(13).font_bold().text_color("#a83a78").child("♥ Font"))
      .child(div().h(32).px(10).flex().items_center().rounded(16).bg("#ffffff").border_2().border_color("#f7a8cb")
        .text_size(13).text_color("#5a3a52").when(Boolean(this.fontSearch), el => el.child(Input.new(this.fontSearch).w_full())))
      .child(v_flex().id("font-list").flex_1().min_h(0).overflow_y_scroll().gap(1).children(list.map(item)));
  }

  // The shown agent's model and effort, read off its screen (tune.js). On a change of agent at
  // once, else every 6 s from the menu's timer (quiet: only redraws when the label changed).
  scanShown(cx, timed = false) {
    const { a } = this.current();
    if (!tuneOf(a) || this.tuneScanning || checking()) return;
    if (timed === false && this.tuneFor === a.address) return;
    this.tuneFor = a.address;
    this.tuneScanning = true;
    const shown = () => `${tuneLabel(a.address, "model")}|${tuneLabel(a.address, "effort")}|${seenTune(a.address).mode}`;
    const before = shown();
    cx.spawn(async cx => {
      await scanTune(a.address, kindOf(a)?.key);
      this.tuneScanning = false;
      if (shown() !== before) cx.notify();
    });
  }

  // The Model or Effort button on the bottom bar: what the agent shows now and a ▾, as a soft
  // pill; it opens the date-sim "tune" popup (tuneMenu).
  tunePill(a, kind, P, font) {
    const label = tuneLabel(a.address, kind), spec = tuneOf(a);
    const n = Math.max(1, spec[kind].choices.length);
    return h_flex().id(`vn-${kind}`).h(26).px(11).gap(6).items_center().rounded(13).cursor_pointer()
      .bg("#00000022").border_1().border_color("#ffffff40").text_size(12.5).font_medium().text_color(P.soft)
      .when(Boolean(font.family), el => el.font_family(font.family))
      .hover(s => s.bg("#00000040").text_color("#ffffff")).tooltip(`Change ${spec[kind].title.toLowerCase()}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => openOverlay({ mod: "date-sim", kind: "popup", width: 260, height: 92 + n * 31,
        props: { part: "tune", kind, terminal: a.address } }))
      .child(kind === "effort" && label ? `${label} effort` : label ?? spec[kind].title).child(div().text_size(10).child("▾"));
  }

  // The Auto button by the Model and Effort pills, for Claude Code and Codex (2026-12-14, at the
  // person's request): pink with ⏵⏵ while auto mode is on, soft like the others while it's off.
  // A click flips it (mode.js): Shift+Tab for Claude Code, /permissions "Approve for me" / "Ask
  // for approval" for Codex. The 6 s scan keeps it in step with changes made in the terminal
  // itself. Until the screen has shown a mode it says "Auto".
  autoPill(a, P, font) {
    const mode = seenTune(a.address).mode, on = mode === "auto", codex = kindOf(a)?.key === "codex";
    const busy = this.autoBusy === a.address, blocked = a.status === "blocked";
    const plain = codex ? "ask" : "manual";
    const tip = blocked ? "They're waiting for your answer. Reply first."
      : codex ? (on ? "Approve for me is on: Codex asks only about actions that look unsafe. Click for Ask for approval. This session only."
        : `Turn on Approve for me, Codex's auto mode${mode && mode !== plain ? ` (now: ${MODE_LABEL[mode]})` : ""}. This session only.`)
      : on ? "Auto mode is on. Click to turn it off (manual)."
      : `Turn auto mode on${mode && mode !== plain ? ` (now: ${MODE_LABEL[mode]})` : ""}`;
    return h_flex().id("vn-auto").h(26).px(11).gap(6).items_center().rounded(13)
      .bg(on ? "#e0559bd9" : "#00000022").border_1().border_color(on ? "#ffffffb0" : "#ffffff40")
      .text_size(12.5).font_medium().text_color(on ? "#ffffff" : P.soft)
      .when(Boolean(font.family), el => el.font_family(font.family))
      .when(!blocked, el => el.cursor_pointer().hover(s => s.bg(on ? "#e0559b" : "#00000040").text_color("#ffffff")))
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => this.toggleAuto(a, !on, cx))
      .child(div().text_size(10).child(on ? "⏵⏵" : "⏸"))
      .child(busy ? "Auto…" : mode ? (on ? "Auto on" : "Auto off") : "Auto");
  }
  toggleAuto(a, on, cx) {
    if (this.autoBusy || a.status === "blocked") return;
    this.autoBusy = a.address;
    cx.notify();
    cx.spawn(async cx => {
      const failed = await setAutoMode(a.address, on, kindOf(a)?.key);
      this.autoBusy = null;
      if (failed) notify({ title: on ? "Auto mode not turned on" : "Auto mode not turned off", body: failed, level: "warning" });
      cx.notify();
    });
  }

  // The popup a Model or Effort button opens: the choices on a cream card like the Aa Text
  // popup's, the current one ticked. A choice types /model or /effort into the agent's terminal.
  tuneMenu(cx) {
    const { kind, terminal, overlay } = props() ?? {};
    const a = agents().find(x => x.address === terminal);
    const all = tuneOf(a), spec = all?.[kind];
    if (!spec) return div();
    const blocked = a?.status === "blocked";
    const pick = (c, cx) => {
      if (blocked || this.tuneBusy) return;
      this.tuneBusy = c.value;
      cx.notify();
      cx.spawn(async () => {
        const failed = await sendTune(terminal, spec.command(c.value));
        if (failed) notify({ title: `${spec.title} not changed`, body: failed, level: "warning" });
        else rememberTune(terminal, { [kind]: kind === "effort" ? c.value : c.label });
        closeOverlay(overlay);
      });
    };
    return v_flex().id("tune-menu").size_full().bg("#fff7fb").border_2().border_color("#f7a8cb").rounded(14).p(6).gap(1)
      .child(div().px(8).pt(2).pb(6).text_size(13).font_bold().text_color("#a83a78").child(`♥ ${spec.title}`))
      .children(spec.choices.map(c => h_flex().id(`tune-${c.value}`).h(30).px(8).gap(8).items_center().rounded(9).flex_none()
        .text_size(13).text_color(blocked ? "#c9a0b8" : "#5a3a52")
        .when(isCurrentTune(terminal, kind, c), el => el.bg("#ffd0e6"))
        .when(!blocked, el => el.cursor_pointer().hover(st => st.bg("#ffe3f0")))
        .on_click((_e, cx) => pick(c, cx))
        .child(div().w(14).flex_none().text_color("#e0559b").child(isCurrentTune(terminal, kind, c) ? "♥" : ""))
        .child(div().flex_1().min_w(0).truncate().font_medium().child(c.label))
        .child(div().flex_none().text_size(11).text_color("#b0628f").child(this.tuneBusy === c.value ? "sending…" : c.hint))))
      .child(div().mx(8).mt(5).h(1).flex_none().bg("#ffd6ea"))
      .child(div().px(8).pt(5).text_size(11).line_height("15px").text_color(blocked ? "#b87400" : "#b0628f")
        .child(blocked ? "They're waiting for your answer. Reply first." : all.note));
  }

  // ---------- menu: the words along the bottom of the chat box ----------
  menu(cx) {
    const P = palette(), font = fontPref();
    const word = (id, text, action) => div().id(id).px(6).text_size(14).font_medium().text_color(P.soft).cursor_pointer()
      .when(Boolean(font.family), el => el.font_family(font.family))
      .hover(s => s.text_color("#ffffff")).on_click(action).child(text);
    const { a } = this.current();
    const tune = Boolean(tuneOf(a));
    if (tune) this.scanShown(cx); // a new agent on screen: read its model and effort at once
    // Files, Changes, Usage and Cast are only in the top bar (taken out here at the person's request).
    return h_flex().size_full().px(24).gap(34).items_center().justify_center()
      .when(Boolean(findNode(layout(), "vn-view")), el => el.child(word("vn-view-flip", viewPref() === "dialogue" ? "Terminal" : "Dialogue",
        () => setShared(VIEW_KEY, viewPref() === "dialogue" ? "terminal" : "dialogue"))))
      .child(word("vn-font", "Aa Text", () => openOverlay({ mod: "date-sim", kind: "popup", width: 320, height: 560, props: { part: "fonts" } })))
      // Like the face cards' "+": left click the default agent, right click new-menu.
      .child(word("vn-new", "New date", () => startDefaultAgent(null))
        .tooltip(defaultAgentKey() === "menu" ? "New agent…" : "New agent here · right-click for more")
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openNewMenu(null); }))
      .child(word("vn-space", "Next space", () => run("space.next")))
      .child(div().flex_1())
      // Model and effort (tune.js), for Claude Code and Codex agents, by the hearts, then Auto
      // (mode.js).
      .when(Boolean(tune), el => el.child(h_flex().gap(8).items_center()
        .child(this.tunePill(a, "model", P, font)).child(this.tunePill(a, "effort", P, font))
        .when(AUTO_KINDS.includes(kindOf(a)?.key), row => row.child(this.autoPill(a, P, font)))))
      // Affection: one heart, plus one for every two replies in this chat, up to five.
      .when(Boolean(a), el => el.child(div().id("vn-hearts").tooltip(`Affection: ${hearts(a)} of 5 (grows with every two replies)`).child(heartRow(hearts(a), "#ffffff", 13))))
      .child(div().id("vn-next").pl(10).text_size(16).text_color("#ffffff").cursor_pointer().on_click(() => run("agent.next")).child("▶"));
  }

  // ---------- manager ----------
  // Name fields; InputState can only be made in init() or an event handler, never in render().
  syncInputs() {
    const chars = characters();
    for (const c of chars) {
      if (this.inputs.has(c.id)) continue;
      const s = InputState.new({ value: c.name });
      s.on("change", () => { const v = s.value().trim(); if (v) updateCharacter(c.id, { name: v }); });
      this.inputs.set(c.id, s);
    }
    for (const id of [...this.inputs.keys()]) if (!chars.some(c => c.id === id)) this.inputs.delete(id);
  }

  async add(paths, cx) {
    for (const p of paths.filter(p => IMAGE_EXT.test(p))) {
      try { addCharacter(baseName(p), await importImage(p)); this.syncInputs(); }
      catch (e) { notify({ title: "Couldn't add that image", body: String(e?.message ?? e), level: "error" }); }
    }
    cx.notify();
  }

  async replace(id, paths, cx) {
    const p = paths.find(p => IMAGE_EXT.test(p));
    if (!p) return;
    try { updateCharacter(id, { image: await importImage(p) }); }
    catch (e) { notify({ title: "Couldn't use that image", body: String(e?.message ?? e), level: "error" }); }
    cx.notify();
  }

  pick(cx, then, multiple) {
    if (checking()) return;
    cx.spawn(async cx => {
      const got = await pickFiles({ prompt: "Choose a character image", multiple }).catch(() => null);
      if (got?.length) await then(got, cx);
    });
  }

  manager() {
    const t = theme();
    const list = agents(), cast = castOf(list), chars = characters(), folder = shownFolder();
    const btn =(id, text, action, danger) => h_flex().id(id).h(26).px(10).items_center().rounded(8).cursor_pointer().text_size(11.5)
      .border_1().border_color(t.border).text_color(danger ? t.ansi1 ?? "#ff6b8b" : t.foreground).bg(t.raised)
      .hover(s => s.bg(t.hover)).on_click(action).child(text);
    const section = text => div().pt(16).pb(8).text_size(11).font_semibold().text_color(t.dim).child(text);

    const who = list.length ? list.map(a => h_flex().py(6).gap(12).items_center().border_b_1().border_color(t.border)
      .child(v_flex().w(190).flex_none()
        .child(div().text_size(12.5).font_medium().truncate().child(a.program?.name ?? "Agent"))
        .child(div().text_size(10.5).text_color(t.dim).truncate().child(where(a))))
      .child(h_flex().flex_1().gap(6).flex_wrap().children(chars.map(c => div().id(`as-${a.address}-${c.id}`).cursor_pointer()
        .on_click((_e, cx) => { assign(a.address, c.id); cx.notify(); })
        .child(face(c, 34, cast[a.address] === c.id ? c.color : "#00000000")))))
      ) : [div().text_size(12).text_color(t.dim).child("No agents running. Start one and pick who they'll be here ♥")];

    // A folder character's pictures come from its folder: its card shows the icon (square) and
    // how many looks it has, and takes no dropped image.
    const cards = chars.map(c => v_flex().id(`ch-${c.id}`).w(160).p(8).gap(6).rounded(12).border_1().border_color(t.border).bg(t.surface)
      .when(!c.variants, el => el.on_drop((e, cx) => this.replace(c.id, e.paths, cx)))
      .child(div().h(c.variants ? 144 : 170).rounded(8).overflow_hidden().bg("#3a2340").child(image(c.image).size_full()))
      .child(this.inputs.has(c.id) ? Input.new(this.inputs.get(c.id)).h(28).px(8).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(c.color) : div().h(28).px(8).text_size(12.5).text_color(c.color).child(c.name))
      .child(h_flex().gap(6).items_center()
        .child(c.variants
          ? div().text_size(10.5).text_color(t.dim).truncate().child(c.blurb)
          : btn(`img-${c.id}`, "Image…", (_e, cx) => this.pick(cx, (p, cx) => this.replace(c.id, p, cx), false)))
        .child(div().flex_1())
        .when(chars.length > 1, el => el.child(btn(`rm-${c.id}`, "Remove", (_e, cx) => { removeCharacter(c.id); this.syncInputs(); cx.notify(); }, true)))));
    cards.push(v_flex().id("ch-add").w(160).h(258).gap(8).items_center().justify_center().rounded(12).cursor_pointer()
      .border_2().border_dashed().border_color(t.accent).text_color(t.accent).hover(s => s.bg(t.hover))
      .on_drop((e, cx) => this.add(e.paths, cx))
      .on_click((_e, cx) => this.pick(cx, (p, cx) => this.add(p, cx), true))
      .child(div().text_size(30).child("+"))
      .child(div().text_size(12).font_medium().child("Add character"))
      .child(div().px(14).text_size(10.5).text_color(t.dim).text_center().child("Click to choose images, or drop them here")));

    return v_flex().id("manager").size_full().bg(t.popover).text_color(t.foreground)
      .child(h_flex().h(48).px(18).items_center().border_b_1().border_color(t.border)
        .child(div().text_size(16).font_semibold().text_color(t.accent).child("♥ Cast"))
        .child(div().pl(10).text_size(11.5).text_color(t.dim).child("Who's who, and what they look like"))
        .child(div().flex_1())
        .child(div().id("mg-close").px(8).text_size(16).text_color(t.dim).cursor_pointer().hover(s => s.text_color(t.foreground))
          .on_click(() => closeOverlay(props()?.overlay)).child("×")))
      .child(v_flex().id("mg-body").flex_1().min_h(0).overflow_y_scrollbar().px(18).pb(18)
        .child(section("WHO'S WHO — click a face to cast that agent"))
        .children(who)
        .child(section("CAST FOLDER"))
        .child(h_flex().gap(8).items_center()
          .child(btn("mg-folder", folder ? "Load another folder…" : "Load folder…", (_e, cx) => this.chooseFolder(cx)))
          .when(Boolean(folder), el => el.child(btn("mg-rescan", "Rescan", (_e, cx) => this.withFolder(cx, () => this.rescan(true)))))
          .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.dim).truncate().child(folder
            ? `From ${folder}`
            : "Every folder in it with card.png and icon.png becomes a character, over its background.png; card_<mood>.png + icon_<mood>.png pairs are its other looks")))
        .child(section("CHARACTERS — drop an image on a card to change it"))
        .child(h_flex().flex_wrap().gap(10).children(cards))
        .child(h_flex().pt(16).gap(8).items_center()
          .child(btn("mg-defaults", "Restore default cast", (_e, cx) => this.withFolder(cx, () => forgetFolder())))
          .child(div().text_size(10.5).text_color(t.dim).child("Added images are copied into mods/date-sim/.cast/images"))));
  }

  // Runs a change to the cast folder, then refreshes the name fields.
  withFolder(cx, work) {
    if (checking() || this.busy) return;
    this.busy = true;
    cx.spawn(async cx => {
      try { await work(); }
      catch (e) { notify({ title: "Couldn't change the cast", body: String(e?.message ?? e), level: "error" }); }
      this.busy = false; this.inputs.clear(); this.syncInputs(); cx.notify();
    });
  }

  chooseFolder(cx) {
    if (checking()) return;
    cx.spawn(async cx => {
      const folder = await pickFolder({ prompt: "Use as cast" }).catch(() => null);
      if (!folder) return;
      this.withFolder(cx, async () => {
        const warnings = await loadFolder(folder);
        if (warnings.length) notify({ title: "Some cast pictures were skipped", body: warnings.join("\n"), level: "warning" });
      });
    });
  }
}
