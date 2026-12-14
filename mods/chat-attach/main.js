// chat-attach: previews of the images waiting in Claude Code's or Codex's prompt, in a strip
// under the chat (the `attach` block of the claude-chat layout).
//
// Claude Code writes each pasted or dropped image to
// %TEMP%\claude\<project>\<session>\images\<N>.png as soon as it is pasted, and puts
// "[Image #N]" in the prompt. This mod reads the prompt (the rows between the last two
// horizontal rules of the focused Claude terminal), finds the session from
// ~/.claude/sessions/<pid>.json (pid: the terminal's foreground claude.exe), copies those
// images into its hidden .cache folder (image() only loads files under ~/.config/herdr-app),
// and grows its block to show them. It shrinks back to nothing when the prompt has none.
//
// Codex (2026-12-12, tested on codex-cli 0.177.4) writes each pasted image to
// %TEMP%\codex-clipboard-<random>.png, with nothing tying it to its session, and shows its prompt
// as the last "› " line above its status line. Its [Image #N] are matched to the clipboard files
// written since that prompt last had no images, oldest first (two Codex sessions pasting at the
// same moment can swap). Image files pasted as paths are attached without a copy: no preview.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { focused, terminals, terminalRows, exec, run, theme, props, shared, setShared } from "herdr";
import * as fs from "fs/promises";

const STRIP = 96;        // block height while previews show, px
const COLUMN = 860;      // the chat column's width (chat-column's prop)
const POLL = 400;        // ms between prompt reads
const FAST_POLL = 80;    // ms between them while a paste is on its way
// A paste on its way (Sweetheart's dialogue sets it the moment Ctrl+V finds an image, 2026-12-13):
// { terminal, at, base, file }. A tile with a spinner shows for it at once, holding the
// clipboard's image (file, saved by date-sim's clip.exe) when there is one, until the prompt has
// more [Image #N] than base; then the agent's own copy takes its place. Given up after PENDING_MS.
const PENDING = "chat-attach.pending";
const PENDING_MS = 8000;
const PENDING_EACH_MS = 1500; // more for each further image: the agent takes them one by one
const pendingAge = p => PENDING_MS + PENDING_EACH_MS * Math.max(0, (p?.n ?? 1) - 1);
const COPIES_PER_ROUND = 4; // agent copies cached per round, so a × never waits behind a big batch
const SPIN = ["◐", "◓", "◑", "◒"];
// Files (not images) attached to the next message in Sweetheart's dialogue: { [terminal]: [path] }.
// Shown as tiles after the images; the × takes one off. date-sim adds them and sends them.
const DOCS = "chat-attach.files";

// The prompt's rows, "" when there is none, or null when the terminal can't be read. Claude
// Code's is between the last two rules; Codex's starts at the last "› " line and runs to the
// blank line above its status line.
function promptText(terminal, kind = "claude") {
  const head = terminalRows(terminal, 0, 1);
  if (!head) return null;
  const from = Math.max(0, head.total - 40);
  const got = terminalRows(terminal, from, head.total - from);
  if (!got) return null;
  const lines = got.rows.map(r => r.cells.map(c => c.text || " ").join(""));
  if (kind === "codex") {
    let start = -1;
    lines.forEach((l, i) => { if (/^\s*›\s/.test(l)) start = i; });
    if (start < 0) return "";
    let end = start + 1;
    while (end < lines.length && lines[end].trim() !== "") end++;
    return lines.slice(start, end).join("\n");
  }
  const rules = [];
  lines.forEach((l, i) => { if (/^\s*─{12,}\s*$/.test(l)) rules.push(i); });
  if (rules.length < 2) return "";
  return lines.slice(rules[rules.length - 2] + 1, rules[rules.length - 1]).join("\n");
}

// The prompt's "[Image #N]" numbers, or null when the prompt can't be read.
function promptImages(terminal, kind) {
  const text = promptText(terminal, kind);
  if (text === null) return null;
  return [...new Set([...text.matchAll(/\[Image #(\d+)\]/g)].map(m => Number(m[1])))];
}

// Takes images out of the agent's prompt by keys, in one burst (2026-12-13; before, an image at
// a time from the prompt's first screen line, which went wrong once the prompt wrapped: a
// [Image #N] split by the wrap read as plain text, and the wrong things were deleted, leaving
// "[Image" and spaces that were sent with the next message). Tested on a spare Claude Code
// session with 20+ images on two lines:
//   - End goes to the end of the cursor's screen line only; Down to the last line first (one per
//     line; more do nothing to a draft), then End, reaches the prompt's real end.
//   - One Left steps over a whole [Image #N]; Backspace takes one whole; Backspace on an empty
//     prompt does nothing.
// So: to the end, then leftwards: for each image from the last, Left over what's between, then
// Backspace, and one more for a space before it (or Delete for one after, at the start), so no
// double spaces are left. Positions to the left don't move as things to the right go, so one
// reading of the prompt does for all of them. all: every image; a prompt of nothing but images
// and spaces is emptied with a Backspace per unit (and a few more, harmless). Codex: Down on its
// last line may walk its history, so only End there (an image on an earlier line of a Codex
// prompt of several lines isn't reached). Returns what it did, for .cache/remove-debug.json.
function logicalPrompt(text) {
  // Claude Code follows the ❯ with a no-break space (U+00A0), which \s matches and " " doesn't;
  // Codex's prompt starts with "› ". Wrapped lines are indented two cells; the space the wrap
  // took is put back. Screen lines are padded with spaces: trimmed.
  const lines = String(text ?? "").split("\n");
  return lines.map((l, i) => (i ? l.replace(/^ {2}/, "") : l.replace(/^\s*[❯›]\s?/, "")).replace(/\s+$/, "")).join(" ").replace(/\s+$/, "");
}

function removeImages(terminal, nums, kind, all = false) {
  const text = promptText(terminal, kind);
  const lines = (text ?? "").split("\n").length;
  const units = logicalPrompt(text).match(/\[Image #\d+\]|./gu) ?? [];
  const want = new Set(all ? units.filter(u => /^\[Image #\d+\]$/.test(u)) : nums.map(n => `[Image #${n}]`));
  const at = units.map((u, i) => want.has(u) ? i : -1).filter(i => i >= 0);
  const done = { terminal, nums, all, prompt: text, units: units.length, at, keys: [] };
  if (!at.length) return done;
  const keys = [...(kind === "codex" ? [] : Array(lines).fill("down")), "end"];
  if (all && units.every(u => u === " " || want.has(u))) {
    keys.push(...Array(units.length + 4).fill("backspace"));
  } else {
    let cursor = units.length;
    const gone = new Set(); // positions already taken (a space can't go twice)
    for (const i of [...at].reverse()) {
      keys.push(...Array(Math.max(0, cursor - (i + 1))).fill("left"), "backspace");
      cursor = i; gone.add(i);
      if (units[i - 1] === " ") { keys.push("backspace"); cursor = i - 1; gone.add(i - 1); }
      else if (i === 0) {
        let k = 1; while (gone.has(k)) k++;
        if (units[k] === " ") { keys.push("delete"); gone.add(k); }
      }
    }
  }
  for (const keyName of keys) {
    try { run("terminal.send_key", { keys: keyName, terminal }); }
    catch (e) { done.error = String(e?.message ?? e); break; }
  }
  done.keys = keys.length;
  return done;
}

export default class Attach extends View {
  init(_props, cx) {
    this.shown = [];          // [{ n, file }]
    this.key = "";            // what was last resolved: terminal, session, numbers
    this.height = null;
    this.paths = null;        // { home, temp }
    this.folders = new Map(); // session id -> its images folder
    // A ×'s click only queues the image here (work started from a click may never run); the
    // loop removes it at once and traces it. removeWake cuts the wait short.
    this.removing = [];       // [{ terminal, n, at }]
    this.removeWake = null;
    cx.spawn(async cx => {
      for (;;) {
        await new Promise(done => { this.removeWake = done; cx.timer.after(this.fast ? FAST_POLL : POLL, done); });
        this.removeWake = null;
        // Every removal queued for a terminal goes in one burst of keys from one reading of its
        // prompt (removeImages). A ×'s tile hides at once (this.gone) until the prompt drops it.
        const batch = this.removing.splice(0);
        for (const term of new Set(batch.map(r => r.terminal))) {
          const mine = batch.filter(r => r.terminal === term), all = mine.some(r => r.all);
          let got;
          try { got = removeImages(term, mine.filter(r => !r.all).map(r => r.n), mine[0].kind, all); } catch (e) { got = { terminal: term, error: String(e?.stack ?? e) }; }
          await this.trace({ clicked: new Date(mine[0].at).toISOString(), ...got }).catch(() => {});
        }
        try { await this.tick(cx); } catch (e) { if (this.paths) fs.writeFile(`${this.paths.home}/.config/herdr-app/mods/chat-attach/.cache/error.txt`, String(e?.stack ?? e)).catch(() => {}); }
      }
    });
  }

  // The last 10 removals, newest last, in .cache/remove-debug.json.
  async trace(entry) {
    const { home } = await this.where();
    const path = `${home}/.config/herdr-app/mods/chat-attach/.cache/remove-debug.json`;
    let list = [];
    try { list = JSON.parse(await fs.readFile(path, "utf8")); } catch {}
    await fs.mkdir(`${home}/.config/herdr-app/mods/chat-attach/.cache`, { recursive: true });
    await fs.writeFile(path, JSON.stringify([...list, entry].slice(-10), null, 1));
  }

  async where() {
    if (!this.paths) {
      const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::Out.Write($HOME + '|' + $env:TEMP)"]);
      const [home, temp] = r.stdout.trim().split("|");
      this.paths = { home: home.replace(/\\/g, "/"), temp: temp.replace(/\\/g, "/") };
    }
    return this.paths;
  }

  // The session's images folder, or null.
  async folder(session) {
    if (this.folders.has(session)) return this.folders.get(session);
    const { temp } = await this.where();
    for (const project of await fs.readdir(`${temp}/claude`).catch(() => [])) {
      const dir = `${temp}/claude/${project}/${session}/images`;
      if (await fs.exists(dir)) { this.folders.set(session, dir); return dir; }
    }
    return null;
  }

  // Codex: the clipboard images its prompt holds, by [Image #N], oldest first (see the top).
  async codexImages(t, nums, cx) {
    const { home, temp } = await this.where();
    this.emptyAt ??= new Map(); // terminal -> when its prompt last had no images
    const since = this.emptyAt.get(t) ?? 0;
    // Herdr's fs has no stat: node lists the files with their times (only when the prompt's images change).
    const r = await exec("node", ["-e", "const fs=require('fs'),d=process.argv[1];process.stdout.write(JSON.stringify(fs.readdirSync(d)"
      + ".filter(n=>/^codex-clipboard-.*\\.(png|jpe?g)$/i.test(n)).map(n=>({name:n,at:fs.statSync(d+'/'+n).mtimeMs}))))", temp], { timeout: 5000 });
    const files = JSON.parse(r.stdout || "[]").filter(f => f.at >= since - 1000).sort((a, b) => a.at - b.at);
    const mine = files.slice(-nums.length);
    if (mine.length < nums.length) return null; // not on disk yet: next poll
    const sorted = [...nums].sort((a, b) => a - b), list = [];
    await fs.mkdir(`${home}/.config/herdr-app/mods/chat-attach/.cache`, { recursive: true });
    for (let i = 0; i < sorted.length; i++) {
      const cached = `${home}/.config/herdr-app/mods/chat-attach/.cache/${mine[i].name}`;
      if (!(await fs.exists(cached))) await fs.writeFile(cached, await fs.readFile(`${temp}/${mine[i].name}`));
      list.push({ n: sorted[i], file: `mods/chat-attach/.cache/${mine[i].name}` });
    }
    return list;
  }

  // The paste on its way into terminal t's prompt, or null. One that has landed (the prompt has
  // more images than when it began) or is too old is cleared for everyone.
  // The paste or drop on its way into terminal t's prompt, or null: { terminal, at, base, n,
  // files } (files: a preview per image, null until saved). One that has landed (the prompt has
  // n more images than when it began) or is too old is cleared for everyone. As its images land,
  // their numbers are given its previews (this.previews), for images the agent keeps no copy of
  // (an image file's path: Codex never does, Claude Code may not).
  pendingFor(t, nums) {
    const p = shared(PENDING);
    const known = this.known?.get(t) ?? new Set();
    const fresh = nums.filter(n => !known.has(n));
    (this.known ??= new Map()).set(t, new Set(nums));
    if (!p) return null;
    if (p.terminal === t && fresh.length) {
      this.previews ??= new Map();
      const landed = Math.max(0, nums.length - (p.base ?? 0)) - fresh.length;
      fresh.forEach((n, i) => {
        const f = p.files?.[landed + i];
        if (f) this.previews.set(`${t}:${n}`, f);
        // Its tile was ×'d before it landed: out it goes now.
        if (this.cancel?.at === p.at && this.cancel.idx.has(landed + i)) { this.removing.push({ terminal: t, n, kind: this.kind, at: Date.now() }); (this.gone ??= new Map()).set(`${t}:${n}`, Date.now()); }
      });
    }
    if (Date.now() - p.at > pendingAge(p) || (p.terminal === t && nums.length >= (p.base ?? 0) + (p.n ?? 1))) { setShared(PENDING, null); return null; }
    return p.terminal === t ? p : null;
  }

  // Spinner tiles for the images of a paste or drop still to land, with their previews.
  pendingTiles(p, count) {
    if (!p) return [];
    const n = p.n ?? 1, left = Math.min(n, (p.base ?? 0) + n - count);
    const cancelled = this.cancel?.at === p.at ? this.cancel.idx : new Set();
    return Array.from({ length: Math.max(0, left) }, (_x, i) => ({ n: null, pidx: n - left + i, at: p.at, file: p.files?.[n - left + i] ?? null, pending: true }))
      .filter(x => !cancelled.has(x.pidx));
  }

  // Tiles for the files (not images) attached to the next message in Sweetheart's dialogue.
  docTiles(t) {
    return ((shared(DOCS) ?? {})[t] ?? []).map(path => ({ n: null, doc: path }));
  }

  async tick(cx) {
    const f = focused();
    const t = f?.shown ?? f?.terminal;
    const term = t && terminals().find(x => x.address === t);
    this.fast = Boolean(shared(PENDING));
    const docs = t ? this.docTiles(t) : [];
    const extra = p => `${p ? `${p.at}:${p.n ?? 1}:${(p.files ?? []).join("|")}` : ""}:${docs.map(d => d.doc).join("|")}`;
    const preview = (n) => this.previews?.get(`${t}:${n}`) ?? null;
    if (term?.program?.key === "codex") {
      const nums = promptImages(t, "codex");
      if (nums === null) return;
      this.term = t; this.kind = "codex";
      const pend = this.pendingFor(t, nums);
      const tiles = [...this.pendingTiles(pend, nums.length), ...docs];
      if (!nums.length) {
        (this.emptyAt ??= new Map()).set(t, Date.now());
        const key = tiles.length ? `${t}:codex::${extra(pend)}` : "";
        if (this.key !== key) { this.key = key; this.show(tiles, cx); }
        return;
      }
      const key = `${t}:codex:${nums.join(",")}:${extra(pend)}`;
      if (key === this.key) return;
      // Images with a preview of ours (dropped or pasted as files) aren't clipboard files of Codex's.
      const ours = nums.filter(n => preview(n)), theirs = nums.filter(n => !preview(n));
      const got = theirs.length ? await this.codexImages(t, theirs, cx) : [];
      const list = [...ours.map(n => ({ n, file: preview(n) })), ...(got ?? theirs.map(n => ({ n, file: null })))].sort((x, y) => x.n - y.n);
      if (!got) this.fast = true;
      else this.key = key;
      return this.show([...list, ...tiles], cx);
    }
    this.kind = "claude";
    const pid = term?.program?.key === "claude" ? term.foreground?.pid : null;
    const nums = pid ? promptImages(t) : [];
    if (nums === null) return; // no view right now: keep what shows
    this.term = t;
    const pend = pid ? this.pendingFor(t, nums) : null;
    const tiles = [...this.pendingTiles(pend, nums.length), ...docs];
    const key = nums.length || tiles.length ? `${t}:${pid}:${nums.join(",")}:${extra(pend)}` : "";
    if (key === this.key) return;
    if (!nums.length) { this.key = key; return this.show(tiles, cx); }

    const { home } = await this.where();
    const session = JSON.parse(await fs.readFile(`${home}/.claude/sessions/${pid}.json`, "utf8")).sessionId;
    if (!session) return;
    const dir = await this.folder(session);
    const list = [];
    let budget = COPIES_PER_ROUND;
    for (const n of nums) {
      // Our own preview when there is one (dropped or pasted as files): no copy to wait for.
      if (preview(n)) { list.push({ n, file: preview(n) }); continue; }
      const name = `${session.slice(0, 8)}-${n}.png`, cached = `${home}/.config/herdr-app/mods/chat-attach/.cache/${name}`;
      if (!(await fs.exists(cached))) {
        if (!dir || budget <= 0 || !(await fs.exists(`${dir}/${n}.png`))) continue;
        budget--;
        await fs.mkdir(`${home}/.config/herdr-app/mods/chat-attach/.cache`, { recursive: true });
        await fs.writeFile(cached, await fs.readFile(`${dir}/${n}.png`));
      }
      list.push({ n, file: `mods/chat-attach/.cache/${name}` });
    }
    // An image not copied yet: a spinner in its place (its × works: its number is known), and
    // look again soon.
    if (list.length < nums.length) {
      this.fast = true;
      const by = new Map(list.map(x => [x.n, x]));
      return this.show([...nums.map(n => by.get(n) ?? { n, file: null, pending: true }), ...tiles], cx);
    }
    this.key = key;
    this.show([...list, ...tiles], cx);
  }

  show(list, cx) {
    // Marks of ×'d or cleared images (this.gone, see hidden) are dropped once the prompt no longer
    // has them.
    const t = this.term, here = new Set(list.filter(x => x.n !== null).map(x => `${t}:${x.n}`));
    if (this.gone) for (const g of [...this.gone.keys()]) if (g.startsWith(`${t}:`) && !here.has(g)) this.gone.delete(g);
    this.shown = list;
    const want = list.length ? STRIP : 0;
    if (want !== this.height) { this.height = want; run("layout.resize", { id: "attach", px: want }); }
    cx.notify();
  }

  // A tile ×'d or cleared hides at once, before the prompt has let go of it; for 5 s at most,
  // so an image whose removal failed shows again rather than being sent unseen.
  hidden(x) {
    const at = x.n !== null ? this.gone?.get(`${this.term}:${x.n}`) : undefined;
    return at !== undefined && Date.now() - at < 5000;
  }

  // Sweetheart (2026-12-13, at the person's request): files dropped anywhere in the window attach
  // to the active agent's chat. This block hands them on as shared "date-sim.drop"; the dialogue
  // (date-sim) attaches them. Other layouts (no sweet prop) are left as they were.
  render(cx) {
    const el = this.renderBody(cx);
    if (!props()?.sweet) return el;
    const drop = e => { const paths = (e?.paths ?? []).filter(Boolean); if (paths.length) setShared("date-sim.drop", { paths, at: Date.now() }); };
    return typeof el?.on_drop === "function" ? el.on_drop(drop) : div().size_full().on_drop(drop).child(el);
  }

  renderBody(cx) {
    const t = theme();
    // A paste just began (every mod re-renders on setShared): look now, not at the next poll.
    const pend = shared(PENDING);
    const seen = JSON.stringify([pend, shared(DOCS)]);
    if (seen !== this.seen) {
      this.seen = seen;
      const w = this.removeWake; this.removeWake = null; w?.();
    }
    const tiles = this.shown.filter(x => !this.hidden(x));
    if (!tiles.length) return div();
    // props.sweet (Sweetheart's chat box): from the left, in line with the dialogue's text box
    // (its px 26), and in the box's colours. Claude Chat centres them in its chat column.
    const sweet = Boolean(props()?.sweet);
    const term = this.term;
    const wake = () => { const w = this.removeWake; this.removeWake = null; w?.(); };
    const hide = (n, cx) => { (this.gone ??= new Map()).set(`${term}:${n}`, Date.now()); cx?.notify?.(); };
    // The ×: an image in the prompt goes out of it (removeImages, with any others queued in the
    // same round); one still on its way is struck now and taken out as it lands (pendingFor).
    const cancel = (x, i, cx) => {
      if (!term) return;
      if (x.n !== null) { hide(x.n, cx); this.removing.push({ terminal: term, n: x.n, kind: this.kind, at: Date.now() }); }
      else if (x.pidx !== undefined) {
        if (this.cancel?.at !== x.at) this.cancel = { at: x.at, idx: new Set() };
        this.cancel.idx.add(x.pidx);
        this.key = null; // redraw without it now
      }
      wake();
    };
    const xBtn = (x, i) => div().id(`att-x-${x.n ?? `p${i}`}`).absolute().top(-6).right(-6).size(18).flex().items_center().justify_center()
      .rounded_full().cursor_pointer().text_size(11).font_bold()
      .bg(sweet ? "#fff5fa" : t.raised).border_1().border_color(sweet ? "#f7a8cb" : t.border).text_color(sweet ? "#d94b91" : t.muted)
      .hover(s => s.bg("#ffffff")).tooltip("Remove this image")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => cancel(x, i, cx))
      .child("×");
    // Clear all (pinned at the right, outside the scrolling row, so it never scrolls away): every
    // image out of the prompt in one burst (removeImages all), the files, a paste on its way.
    const count = tiles.length;
    const clearAll = div().id("att-clear").mb(18).h(26).px(12).flex().flex_none().items_center().rounded(13).cursor_pointer()
      .text_size(11.5).font_semibold().whitespace_nowrap()
      .bg(sweet ? "#fff5fa" : t.raised).border_1().border_color(sweet ? "#f7a8cb" : t.border).text_color(sweet ? "#d94b91" : t.muted)
      .hover(s => s.bg("#ffffff")).tooltip("Remove every attachment")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        if (!term) return;
        const docs = shared(DOCS) ?? {};
        if ((docs[term] ?? []).length) setShared(DOCS, { ...docs, [term]: [] });
        const pend = shared(PENDING);
        if (pend?.terminal === term) {
          // Images still on their way are struck too, and taken out as they land.
          this.cancel = { at: pend.at, idx: new Set(Array.from({ length: pend.n ?? 1 }, (_x, k) => k)) };
        }
        for (const x of this.shown) if (x.n !== null && !x.doc) hide(x.n);
        this.removing.push({ terminal: term, all: true, kind: this.kind, at: Date.now() });
        this.key = null;
        wake();
        cx?.notify?.();
      })
      .child(count > 1 ? `Clear all (${count})` : "Clear all");
    const tile = (x, i) => x.doc ? this.docTile(x.doc, i, sweet, t) :
      v_flex().id(`att-${x.n ?? `p${i}`}`).flex_none().gap(3).items_center().child(
        div().relative().h(62).w(96)
          .child(div().size_full().rounded(8).overflow_hidden().border_1().border_color(sweet ? "#ffd6ea" : t.border).bg(t.background)
            .when(Boolean(x.file), el => el.child(image(x.file).size_full())))
          // On its way: a spinner over the image (or the empty tile) until it's ready.
          .when(Boolean(x.pending), el => el.child(div().absolute().top(0).left(0).size_full().rounded(8).flex().items_center().justify_center()
            .bg(x.file ? "#00000055" : "#00000000")
            .child(div().size(26).rounded_full().flex().items_center().justify_center().bg(sweet ? "#fff5fa" : t.raised)
              .text_size(16).text_color(sweet ? "#d94b91" : t.muted).frames(SPIN, 120).child(SPIN[0]))))
          .child(xBtn(x, i)))
        .child(div().text_size(10).text_color(sweet ? "#ffe3f0" : t.muted).child(x.n === null ? "Attaching…" : `Image #${x.n}`));
    // Many attachments scroll sideways (the wheel works over them) instead of running off the box.
    return h_flex().size_full().when(!sweet, el => el.justify_center()).child(
      h_flex().w_full().when(!sweet, el => el.max_w(COLUMN)).h_full().px(sweet ? 26 : 28).gap(14).items_end()
        .child(h_flex().id("att-row").flex_1().min_w(0).h_full().pt(12).pb(10).px(4).gap(14).items_end().overflow_x_scroll()
          .children(tiles.map(tile)))
        .child(clearAll));
  }

  // A file attached to the next message: its kind (the extension) in the tile, its name under it.
  docTile(path, i, sweet, t) {
    const name = String(path).split(/[\\/]/).pop();
    const ext = (name.match(/\.([^.]+)$/)?.[1] ?? "file").slice(0, 5).toUpperCase();
    const term = this.term;
    return v_flex().id(`att-doc-${i}`).flex_none().gap(3).items_center().w(96).child(
      div().relative().h(62).w(96)
        .child(v_flex().size_full().rounded(8).items_center().justify_center().gap(2).border_1()
          .border_color(sweet ? "#ffd6ea" : t.border).bg(sweet ? "#fff5fa" : t.raised).tooltip(path)
          .child(div().text_size(20).child("📄"))
          .child(div().text_size(10).font_bold().text_color(sweet ? "#d94b91" : t.muted).child(ext)))
        .child(div().id(`att-doc-x-${i}`).absolute().top(-6).right(-6).size(18).flex().items_center().justify_center()
          .rounded_full().cursor_pointer().text_size(11).font_bold()
          .bg(sweet ? "#fff5fa" : t.raised).border_1().border_color(sweet ? "#f7a8cb" : t.border).text_color(sweet ? "#d94b91" : t.muted)
          .hover(s => s.bg("#ffffff")).tooltip("Remove this file")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => {
            if (!term) return;
            const all = shared(DOCS) ?? {};
            setShared(DOCS, { ...all, [term]: (all[term] ?? []).filter(p => p !== path) });
          })
          .child("×")))
      .child(div().w_full().text_size(10).text_center().truncate().text_color(sweet ? "#ffe3f0" : t.muted).child(name));
  }
}
