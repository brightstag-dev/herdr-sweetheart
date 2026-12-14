// Context menus (Herdr's items). Opened as a popup with
// props { tab: "pane" | "tab" | "space" | "global", target }.
// ↑/↓ move, Enter runs, Esc closes. An item is [label, command, args];
// a command "worktree" opens the worktree dialog instead.
//
// chat-menu (a clone of `menu`, 2026-12-11): on a terminal it also offers its
// links. A menu is not told which cell was right-clicked, so the links come
// from the terminal's selection when there is one (double-click a word, or
// drag), else from the last rows on screen, newest first. URLs can be copied
// or opened; files and folders that exist are opened in VS Code (at their
// :line:col when shown) or their path copied. Commands starting "link." are
// handled here, not by run().
// "Select all" selects the text in Claude Code's prompt (between its last two
// ─ rules; "prompt.select"), or the whole terminal elsewhere. Then "Copy" shows.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, keys, window, terminals, spaces, panes, exec, terminalRows, checking, notify } from "herdr";

const MAX_URLS = 3;
const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;
const MAX_FILES = 3;
const SCAN_ROWS = 60;

// The text of rows [from, from+count), soft-wrapped rows joined without a newline.
function rowsText(terminal, from, count, firstCol = 0, lastCol = Infinity) {
  const r = terminalRows(terminal, Math.max(0, from), count);
  if (!r) return "";
  let out = "";
  r.rows.forEach((row, i) => {
    const a = i === 0 ? firstCol : 0;
    const b = i === r.rows.length - 1 ? lastCol : Infinity;
    let col = 0, line = "";
    for (const c of row.cells) {
      if (col >= a && col <= b) line += c.text === "" ? " " : c.text;
      col += c.wide ? 2 : 1;
    }
    out += row.wrapped && i < r.rows.length - 1 ? line : line.trimEnd() + "\n";
  });
  return out;
}

function selectionText(term) {
  const s = term?.selection;
  if (!s) return "";
  let [a, b] = [s.start, s.end];
  if (b.row < a.row || (b.row === a.row && b.col < a.col)) [a, b] = [b, a];
  return rowsText(term.address, a.row, Math.min(128, b.row - a.row + 1), a.col, b.col).trim();
}

function screenText(term) {
  const probe = terminalRows(term.address, 0, 1);
  if (!probe) return "";
  return rowsText(term.address, probe.total - SCAN_ROWS, SCAN_ROWS);
}

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/g;
const PATH_RE = /(?:[A-Za-z]:[\\/]|~[\\/]|\.{1,2}[\\/]|[\\/])?(?:[\w.@+~-]+[\\/])*[\w.@+~-]+(?::\d+(?::\d+)?)?/g;

const trimUrl = (u) => {
  u = u.replace(/[.,;:!?'"]+$/, "");
  // Drop a closing bracket the URL didn't open, as in "(see https://x.y/z)".
  for (const [o, c] of [["(", ")"], ["[", "]"], ["{", "}"]])
    while (u.endsWith(c) && u.split(o).length < u.split(c).length) u = u.slice(0, -1);
  return u;
};

// Newest-first unique URLs and path candidates in text (later text is newer).
function findLinks(text, wholeIsCandidate) {
  const urls = [...text.matchAll(URL_RE)].map((m) => trimUrl(m[0]));
  const rest = text.replace(URL_RE, " ");
  let paths = [...rest.matchAll(PATH_RE)]
    .map((m) => m[0].replace(/[.,;:]+$/, ""))
    .filter((p) => /[\\/]/.test(p) && p.length > 2);
  if (wholeIsCandidate && !urls.length && text && !text.includes("\n")) paths.push(text);
  const uniq = (xs) => [...new Set(xs.reverse())];
  return { urls: uniq(urls), paths: uniq(paths) };
}

// Which candidates exist, resolved against cwd: [{path, line, col, dir}], in order.
const EXISTS_JS = `
const fs = require("fs"), path = require("path"), os = require("os");
const [cwd, ...cands] = process.argv.slice(1);
const out = [];
for (const c of cands) {
  const m = /^(.*?)(?::(\\d+)(?::(\\d+))?)?$/.exec(c);
  let p = m[1];
  if (/^~[\\\\/]/.test(p)) p = path.join(os.homedir(), p.slice(2));
  const abs = path.resolve(cwd || ".", p);
  try {
    const st = fs.statSync(abs);
    out.push({ path: abs, line: m[2] ? +m[2] : null, col: m[3] ? +m[3] : null, dir: st.isDirectory() });
  } catch {}
}
console.log(JSON.stringify(out));`;

async function existing(cwd, cands, on) {
  if (!cands.length) return [];
  const r = await exec("node", ["-e", EXISTS_JS, cwd ?? "", ...cands.slice(0, 40)], { on, timeout: 5000 });
  if (r.code !== 0) return [];
  const seen = new Set();
  return JSON.parse(r.stdout).filter((f) => !seen.has(f.path) && seen.add(f.path));
}

// A terminal's links: { urls: [...], files: [...] }.
async function terminalLinks(term) {
  const sel = selectionText(term);
  const { urls, paths } = findLinks(sel || screenText(term), !!sel);
  const files = await existing(term.cwd, paths, term.machine ?? null).catch(() => []);
  return { urls: urls.slice(0, MAX_URLS), files: files.slice(0, MAX_FILES), selection: sel };
}

const short = (s, n = 38) => (s.length > n ? "…" + s.slice(s.length - n + 1) : s);
const shortUrl = (u) => short(u.replace(/^https?:\/\//, ""));

function linkItems(links) {
  if (!links) return [];
  const many = links.urls.length + links.files.length > 1;
  const out = [];
  for (const u of links.urls) {
    out.push([many ? `Copy ${shortUrl(u)}` : "Copy link", "link.copy", { text: u }]);
    if (!many) out.push(["Open link", "link.open", { url: u }]);
  }
  for (const f of links.files) {
    const at = f.line ? `:${f.line}${f.col ? `:${f.col}` : ""}` : "";
    const name = short(f.path.split(/[\\/]/).slice(-2).join("/") + at, 34);
    // A picture can be viewed large in date-sim's lightbox (2026-12-12).
    if (!f.dir && IMAGE_RE.test(f.path)) out.push([many ? `View ${name}` : "View picture", "link.view", f]);
    out.push([many ? `VS Code: ${name}` : `Open in VS Code`, "link.code", f]);
    if (!many) out.push(["Copy path", "link.copy", { text: f.path }]);
  }
  if (links.selection) out.unshift(["Copy", "link.copy", { text: links.selection }]);
  return out;
}

// The prompt's text range in cells: from just after "❯ " to its last non-blank cell.
function promptRange(t) {
  const head = terminalRows(t, 0, 1);
  if (!head) return null;
  const from = Math.max(0, head.total - 60);
  const got = terminalRows(t, from, head.total - from);
  if (!got) return null;
  // Each row as [{ text, col }], counting wide graphemes as two columns.
  const rows = got.rows.map(r => { let col = 0; return r.cells.map(c => { const cell = { text: c.text || " ", col }; col += c.wide ? 2 : 1; return cell; }); });
  const line = r => r.map(c => c.text).join("");
  const rules = [];
  rows.forEach((r, i) => { if (/^\s*─{12,}\s*$/.test(line(r))) rules.push(i); });
  if (rules.length < 2) return null;
  const top = rules[rules.length - 2] + 1, bottom = rules[rules.length - 1] - 1;
  if (bottom < top) return null;
  const first = rows[top], mark = first.findIndex(c => c.text === "❯" || c.text === ">");
  if (mark < 0) return null;
  let s = mark + 1;
  while (s < first.length && !first[s].text.trim()) s++;
  if (s >= first.length) return null;
  // The empty prompt's grey suggestion looks like 'Try "…"' and is not text.
  if (top === bottom && /^Try "/.test(first.slice(s).map(c => c.text).join(""))) return null;
  for (let i = bottom; i >= top; i--) {
    const r = rows[i];
    for (let j = r.length - 1; j >= (i === top ? s : 0); j--) {
      if (r[j].text.trim()) return { start: { row: from + top, col: first[s].col }, end: { row: from + i, col: r[j].col } };
    }
  }
  return null;
}

// Opens date-sim's lightbox on the picture (it copies the file where image() can load it).
function viewPicture(path) {
  openOverlay({ mod: "date-sim", kind: "dialog", frame: "none", width: 0.96, height: 0.96, props: { part: "lightbox", path } });
}

function openInCode(f) {
  const args = f.line ? ["-g", `${f.path}:${f.line}${f.col ? `:${f.col}` : ""}`] : [f.path];
  exec("code.cmd", args).catch((e) => notify({ title: "Couldn't start VS Code", body: String(e), level: "error" }));
}

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

function items(p, git, links, prompt) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "pane": {
      // A kept sub-agent can go back under its parent, still running.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const parent = term?.parent && all.find((t) => t.address === term.parent);
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      // A terminal shown outside a tab (a layout terminal block, a window) has
      // no pane to split, zoom or close: its pane is the block's id.
      const inTab = panes().some((pane) => pane.pane === tg.pane);
      return [
        ...linkItems(links),
        // Select all: the text in Claude Code's prompt when there is some, else the whole terminal.
        prompt ? ["Select all", "prompt.select", { terminal: tg.terminal, ...prompt }] : ["Select all", "terminal.select_all", { terminal: tg.terminal }],
        ...(inTab
          ? [
              ["Rename", "pane.rename", { pane: tg.pane }],
              ["Split right", "pane.split", { direction: "right", pane: tg.pane }],
              ["Split down", "pane.split", { direction: "down", pane: tg.pane }],
              ["Zoom", "pane.zoom", { pane: tg.pane }],
            ]
          : []),
        ...(term
          ? [
              toProgram
                ? ["Use Herdr right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" }]
                : ["Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: "program" }],
            ]
          : []),
        ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
        ...(inTab ? [["Close pane", "pane.close", { pane: tg.pane }]] : []),
      ];
    }
    case "tab":
      return [
        ["Rename", "tab.rename", { id: tg.id }],
        ["New tab", "tab.new", { space: tg.space }],
        ["Close", "tab.close", { id: tg.id }],
      ];
    case "space":
      return [
        ["Rename", "space.rename", { id: tg.id }],
        ...(git ? [["New worktree", "worktree", { space: tg.id, action: "new" }], ["Open worktree", "worktree", { space: tg.id, action: "open" }]] : []),
        ...(git === "linked" ? [["Remove worktree", "worktree", { space: tg.id, action: "remove" }]] : []),
        ["Close", "space.close", { id: tg.id }],
      ];
    default:
      return [
        ["New space", "space.new", {}],
        ["Keybinds", "app.help", {}],
        ["Theme: graphite", "app.theme", { name: "graphite" }],
        ["Theme: ink", "app.theme", { name: "ink" }],
        ["Theme: moss", "app.theme", { name: "moss" }],
        ["Theme: atom one dark", "app.theme", { name: "atom-one-dark" }],
      ];
  }
}

function menuIcon(command, args) {
  if (command === "link.copy") return "mods/workspace-chrome/files.svg";
  if (command === "link.view") return "mods/workspace-chrome/monitor.svg";
  if (command === "link.open") return "mods/workspace-chrome/monitor.svg";
  if (command === "link.code") return `mods/workspace-chrome/${args?.dir ? "folder" : "file-text"}.svg`;
  const name =command.endsWith(".close") ? "x" : command.endsWith(".rename") ? "square-pen" : command.endsWith(".new") ? "plus" : command === "worktree" ? "git-branch" : command === "app.help" ? "terminal" : command === "app.theme" ? "settings" : command === "pane.split" ? (args?.direction === "down" ? "panel-bottom" : "panel-right") : command === "pane.zoom" || command === "prompt.select" || command === "terminal.select_all" ? "square" : "terminal";
  return `mods/workspace-chrome/${name}.svg`;
}

function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

// The key bound to a command, for the hint on the right.
function shortcut(name, args) {
  // `pane.split:right` binds pane.split with { direction: "right" }.
  const value = args && Object.values(args)[0];
  const k = keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`));
  return formatShortcut(k?.keys, window()?.platform === "macos");
}

export default class Menu extends View {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.links = null;
    this.prompt = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props();
    const term = p?.tab === "pane" && terminals().find((t) => t.address === p.target?.terminal);
    if (term && term.program?.key === "claude" && !checking()) this.prompt = promptRange(term.address);
    if (term && !checking())
      cx.spawn(async (cx) => {
        this.links = await terminalLinks(term).catch(() => null);
        this.at = 0;
        cx.notify();
      });
    const space = p?.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && place(space);
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  choose(i, cx) {
    const it = items(props(), this.git, this.links, this.prompt)[i];
    if (!it) return;
    closeOverlay(props()?.overlay);
    if (it[1] === "link.copy") cx.write_to_clipboard(it[2].text);
    else if (it[1] === "link.open") cx.open_url(it[2].url);
    else if (it[1] === "link.code") openInCode(it[2]);
    else if (it[1] === "link.view") viewPicture(it[2].path);
    else if (it[1] === "prompt.select") run("terminal.select", { terminal: it[2].terminal, at: it[2].start, to: it[2].end });
    else if (it[1] === "worktree") openOverlay({ mod: "worktree", kind: "dialog", ...(it[2].action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }), props: it[2] });
    else run(it[1], it[2]);
  }

  render(cx) {
    const t = theme();
    const list = items(props(), this.git, this.links, this.prompt);
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(this.at, cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .children(
        list.map((it, i) =>
          v_flex()
            .when(i > 0 && ((list[i - 1][1].startsWith("link.") && !it[1].startsWith("link.")) || it[1].endsWith(".close") || it[1] === "app.help" || (it[1] === "app.theme" && list[i - 1][1] !== "app.theme")), el => el.child(div().mx(7).my(4).h(1).bg(t.border)))
            .child(h_flex()
            .id(`mi-${i}`)
            .h(31)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .justify_between()
            .text_color(t.foreground)
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.choose(i, cx))
            .child(svg(menuIcon(it[1], it[2])).size(14).flex_none().text_color(t.muted))
            .child(div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().child(it[0]))
            .child(div().text_size(11).text_color(t.dim).child(shortcut(it[1], it[2])))),
        ),
      );
  }
}
