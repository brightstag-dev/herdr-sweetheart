import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, hc, run, shared, setAgentOrder, window, layoutOptions } from "herdr";

const rank = { blocked: 4, done: 3, working: 2, idle: 1 };
const urgency = status => rank[status] ?? 0;
const sections = { blocked: "Needs you", done: "Done", working: "Working", idle: "Idle" };

// Closing sessions. An agent's pane closes; when it is the only pane in its tab
// the tab closes. A space whose last tab would go gets a plain terminal tab
// first, so closing sessions never closes a space.
function closeAgents(list) {
  const all = panes();
  const closing = new Set(list.map(a => a.pane));
  const tabsLeft = new Map();   // space -> tabs that keep a pane
  for (const space of spaces()) {
    tabsLeft.set(space.id, (space.tabs ?? []).filter(tab =>
      all.some(p => p.tab === tab.id && !closing.has(p.pane))).length);
  }
  for (const [space, left] of tabsLeft) {
    if (left === 0 && list.some(a => a.space === space)) run("tab.new", { space, focus: false });
  }
  for (const a of list) {
    if (!a.pane || !all.some(p => p.pane === a.pane)) { run("terminal.kill", { terminal: a.address }); continue; }
    const alone = all.filter(p => p.tab === a.tab).every(p => closing.has(p.pane));
    if (alone) run("tab.close", { id: a.tab, confirmed: true });
    else run("pane.close", { pane: a.pane });
  }
}
// Idle or done, and so are its helpers: nothing is lost by closing it.
const quiet = (a, members) => [a.status, ...members.map(k => k.status)].every(s => s === "idle" || s === "done" || s == null);

export const groupedBySpace = () => shared("agents.sort") === "grouped";

// Keep the same title rules as the shipped Agents list.
const clean = s => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function labelsFor(list) {
  const leads = new Map();
  for (const pane of panes()) {
    if (!pane.terminal) continue;
    const lead = leads.get(pane.tab);
    if (!lead || (!lead.program?.agent && (pane.program?.agent || (!lead.focused && pane.focused)))) leads.set(pane.tab, pane);
  }
  const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
  const counts = new Map();
  for (const a of list) counts.set(a.tab, (counts.get(a.tab) ?? 0) + 1);
  const labels = new Map();
  const seen = new Map();
  for (const a of list) {
    const tab = tabs.get(a.tab);
    const many = counts.get(a.tab) > 1;
    const lead = many ? a : leads.get(a.tab);
    const program = lead?.program?.name;
    const live = clean(lead?.title);
    const path = /^[~/]|^[A-Za-z]:\\/.test((lead?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
    const telling = live && live !== (lead?.terminal ?? lead?.address) && live !== program && !path && !live.includes("@") && live.toLowerCase() !== lead?.program?.key;
    const label = tab ? ((tab.name === program || !tab.named || many) && telling ? live : tab.name) : a.title || a.program?.name || "";
    const detail = /^\d+$/.test(label) ? null : label;
    const key = JSON.stringify([a.space_name, detail]);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    labels.set(a.address, { label, detail, key });
  }
  for (const entry of labels.values()) {
    if (entry.detail === null && seen.get(entry.key) > 1) entry.detail = entry.label;
  }
  return labels;
}

function age(ms) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

function appIcon(program, size, t) {
  if (!program?.icon) return null;
  return program.tint
    ? svg(program.icon).size(size).flex_none().text_color(t.foreground)
    : image(program.icon).size(size).flex_none();
}

// Sweetheart (t.vn or t.pill): the agent's character face, the same look date-sim's face chips
// show, beside the program's icon. Read only from date-sim's shared cast ("date-sim.*" in
// shared.json, JSON text): date-sim assigns the characters, so until it has, there is no face.
// Mods can't import each other's code, so face() in date-sim's main.js is copied here, smaller.
const DATE_SIM_DEFAULTS = ["aiko", "ren", "mika", "sora", "yuki"];
const parsed = new Map();   // shared key -> { raw, value }: parse each only when it changes
function sharedJson(key, fallback) {
  const raw = shared(key);
  if (typeof raw !== "string") return fallback;
  const hit = parsed.get(key);
  if (hit?.raw === raw) return hit.value;
  let value = fallback;
  try { value = JSON.parse(raw); } catch {}
  parsed.set(key, { raw, value });
  return value;
}
// The agent's character ({ id, name, image, variants? }), or null while date-sim hasn't cast it.
function castCharacter(address) {
  const id = sharedJson("date-sim.cast", {})?.[address];
  if (!id) return null;
  let chars = sharedJson("date-sim.characters", null);
  if (!Array.isArray(chars) || !chars.length) chars = DATE_SIM_DEFAULTS.map(id => ({ id, name: id[0].toUpperCase() + id.slice(1), image: `mods/date-sim/art/${id}.svg` }));
  return chars.find(x => x.id === id) ?? null;
}
function castFace(c, address, size, ring) {
  if (!c) return null;
  const v =c.variants?.length ? c.variants[(sharedJson("date-sim.looks", {})?.[address]?.i ?? 0) % c.variants.length] : null;
  const ring_ = div().w(size).h(size).flex_none().rounded_full().overflow_hidden().border_1().border_color(ring).bg("#3a2340");
  if (v?.icon) return ring_.child(image(v.icon).size_full());
  if (v?.stage) { const w = size * 16 / 9; return ring_.child(div().w(w).h(size).ml(-(w - size) / 2).child(image(v.stage).size_full())); }
  if (!c.image) return null;
  return ring_.child(div().w(size * 2).h(size * 3).ml(-size / 2).mt(-size * 0.72).child(image(c.image).size_full()));
}

export function mark(t, status, compact = false) {
  if (status === "blocked") return h_flex().h(18).px(compact ? 4 : 6).flex_none().items_center().justify_center().rounded(5)
    .bg(t.blocked + "26").text_color(t.blocked).text_size(10.5).font_semibold().child(compact ? "!" : "Needs you");
  const slot = h_flex().w(14).flex_none().items_center().justify_center();
  if (status === "working") return slot.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
  const dot = div().size(7).rounded_full();
  if (status === "idle") return slot.child(dot.border(1.5).border_color(t.idle ?? t.dim));
  return status === "done" ? slot.child(dot.bg(t.done)) : slot;
}

// Agent address -> helpers folded (true) or shown (false), as the person last chose. Read fresh
// each time: several copies of this mod share the store, and none may write over another's click.
function helperChoices() {
  try {
    const value = JSON.parse(localStorage.getItem("helpers.folded") ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
const saveHelperChoices = choices => localStorage.setItem("helpers.folded", JSON.stringify(choices));

export class AgentList {
  constructor(cx, persist) {
    this.persist = persist;
    this.idleOpen = localStorage.getItem("idle.open") === "true";
    this.folded = new Set();
    this.pendingPins = new Map();
    this.writingPins = new Set();
    this.restoringPins = new Set();
    try { this.changed = JSON.parse(localStorage.getItem("agents.changed") ?? "{}"); }
    catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};

    if (persist) cx.timer.every(30000, cx => { if (window()?.visible && agents().length) cx.notify(); });
  }

  restorePins(all) {
    const stored = localStorage.getItem("agents.pendingPins");
    if (!stored) return;
    let pins;
    try { pins = JSON.parse(stored); } catch { return; }
    if (!Array.isArray(pins) || !pins.length) return;

    const live = new Map(all.filter(terminal => terminal.state === "live").map(terminal => [terminal.address, terminal]));
    // The core's label is the confirmation, even if the write was sent earlier.
    const pending = pins.filter(address => {
      if (typeof address !== "string" || !address) return false;
      const terminal = live.get(address);
      if (!terminal || terminal.labels?.["herdr.pinned"]) {
        this.restoringPins.delete(address);
        return !terminal;
      }
      if (!this.restoringPins.has(address)) {
        this.restoringPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length !== pins.length) localStorage.setItem("agents.pendingPins", JSON.stringify(pending));
  }

  togglePin(agent, cx) {
    const request = this.pendingPins.get(agent.address);
    this.writePin(agent.address, !(request?.visible ? request.pinned : agent.pinned), cx);
  }

  writePin(address, pinned, cx) {
    const request = { pinned, accepted: false, visible: true };
    this.pendingPins.set(address, request);
    this.hovered = null;
    this.confirmClose = 0;   // until when "Close all" waits for its second click
    cx.notify();
    // The feedback can expire while an older request still holds up this one.
    cx.timer.after(4000, cx => {
      if (this.pendingPins.get(address) !== request) return;
      request.visible = false;
      if (request.accepted) this.pendingPins.delete(address);
      cx.notify();
    });

    // Use the same core label as terminal.pin, with a result we can check.
    // Serialize clicks on one row so a slow pin cannot overwrite a newer unpin.
    if (this.writingPins.has(address)) return;
    this.writingPins.add(address);
    cx.spawn(async cx => {
      try {
        for (let next = this.pendingPins.get(address); next; next = this.pendingPins.get(address)) {
          let accepted = false;
          try {
            const result = await hc(["label", address, `herdr.pinned=${next.pinned ? "1" : ""}`]);
            accepted = result.code === 0;
          } catch {}
          if (this.pendingPins.get(address) !== next) continue;
          if (accepted && next.visible) next.accepted = true;
          else this.pendingPins.delete(address);
          cx.notify();
          break;
        }
      } finally {
        this.writingPins.delete(address);
      }
    });
  }

  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const status = a.status === "done" ? "idle" : a.status;
      const previous = this.changed[a.address];
      if ((previous?.s ?? previous?.status) === status) continue;
      this.changed[a.address] = { s: status, at: now };
      dirty = true;
    }
    if (!dirty) return;
    const addresses = new Set(list.map(a => a.address));
    for (const [address, entry] of Object.entries(this.changed)) {
      if (!addresses.has(address) && now - entry.at > 30 * 86400000) {
        delete this.changed[address];
      }
    }
    // A fold outlives its agent only as long as the agent's age record does.
    if (this.persist) {
      const choices = helperChoices();
      const stale = Object.keys(choices).filter(a => !addresses.has(a) && !(a in this.changed));
      if (stale.length) { for (const a of stale) delete choices[a]; saveHelperChoices(choices); }
    }
    if (this.persist) localStorage.setItem("agents.changed", JSON.stringify(this.changed));
  }

  // `nested`: drawn under its space's row, so the title never repeats the space's name.
  row(t, a, { label, detail }, members, now, byPriority, folded, forced, nested = false) {
    const toggle = (_e, cx) => {
      cx.stop_propagation();
      saveHelperChoices({ ...helperChoices(), [a.address]: !folded });
      cx.notify();
    };
    const duration = age(now - this.changed[a.address].at);
    const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
    const pic = appIcon(a.program, 15, t);
    const who = t.vn || t.pill ? castCharacter(a.address) : null;
    const cast = castFace(who, a.address, 20, a.focused ? "#ffffff" : "#f7a8cb");
    // Sweetheart's hover text names the character: "<Agent name> - <Task>".
    const task = detail ?? (/^\d+$/.test(label) ? null : label);
    const hoverText = who?.name
      ? `${[who.name, task].filter(Boolean).join(" - ")}${machine ? ` · ${machine}` : ""}`
      : [a.space_name, detail, machine].filter(Boolean).join(" · ");
    const full =!nested && (byPriority || a.pinned);
    const title = full ? a.space_name || label : detail ?? (/^\d+$/.test(label) ? a.program?.name || label : label);
    const helperStatus = members.reduce((top, kid) => urgency(kid.status) > urgency(top) ? kid.status : top, null);
    return h_flex().id(`agent-${a.address}`).h(nested ? 28 : 30).pl(nested ? 26 : 8).pr(8).gap(7).rounded(7).flex_none().items_center()
      .when(a.focused, el => el.bg(t.selected))
      .hover(s => s.bg(t.hover)).cursor_pointer()
      // Sweetheart (t.pill): each conversation is a pill of its own.
      .when(Boolean(t.pill), el => el.bg(a.focused ? t.selected : t.pill).border_2().border_color(t.border).rounded(15).mb(4).font_medium())
      // Expanded Sweetheart (t.vn): a plain row, tinted when hovered or current.
      .when(Boolean(t.vn), el => el.rounded(12).mb(1))
      .tooltip(hoverText)
      .on_hover((over, cx) => {
        if (over) this.hovered = a.address;
        else if (this.hovered === a.address) this.hovered = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .when(Boolean(pic), el => el.child(div().id(`agent-icon-${a.address}`).flex_none().child(pic)
        .when(members.length > 0 && !forced, icon => icon.on_click(toggle))))
      .when(Boolean(cast), el => el.child(div().id(`agent-face-${a.address}`).flex_none().ml(-2).child(cast)))
      .child(h_flex().flex_1().min_w(0).items_center().gap(5)
        .child(div().min_w(0).max_w(full && detail ? 112 : 200).truncate().text_color(a.status === "idle" && !a.focused ? t.muted : t.foreground).child(title))
        .when(full && Boolean(detail), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${detail}`))))
      .when(Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))
      .when(members.length > 0, el => el.child(h_flex().id(`helper-fold-${a.address}`).gap(2).flex_none().items_center()
        .text_size(11.5).text_color(folded ? t[helperStatus] ?? t.dim : t.dim)
        .when(!forced, btn => btn.h(18).px(3).rounded(4).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(toggle).tooltip(folded ? "Show helpers" : "Hide helpers"))
        .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11))
        .when(folded, btn => btn.child(String(members.length)))))
      .when(this.hovered === a.address, el => el.child(
        div().id(`pin-${a.address}`).p(2).rounded(4).flex_none().text_color(t.dim).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip(a.pinned ? "Unpin" : "Pin to the top")
          .on_click((_e, cx) => {
            cx.stop_propagation();
            this.togglePin(a, cx);
          })
          .child(svg(`mods/workspace-chrome/${a.pinned ? "pin-off" : "pin"}.svg`).size(13))))
      .when(this.hovered === a.address && quiet(a, members), el => el.child(
        div().id(`close-${a.address}`).p(2).rounded(4).flex_none().text_color(t.dim).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Close this session")
          .on_click((_e, cx) => {
            cx.stop_propagation();
            this.hovered = null;
            closeAgents([a]);
            cx.notify();
          })
          .child(svg("mods/workspace-chrome/x.svg").size(13))))
      .when(this.hovered !== a.address, el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(duration)))
      .child(mark(t, a.status, byPriority && !a.pinned));
  }

  // A plain terminal (a shell, or a program run in one) under its space's row, after the agents
  // (Sweetheart, 2026-12-13, at the person's request). A click shows it; hovered, an idle shell
  // gets a × that closes it the way an agent's × does (so a space's last tab is replaced).
  shellRow(t, p, space) {
    const id = `shell-${p.pane}`;
    const pic = appIcon(p.program, 15, t);
    const name = p.name || p.program?.name || "Terminal";
    const folder = p.cwd ? p.cwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() : null;
    return h_flex().id(id).h(28).pl(26).pr(8).gap(7).rounded(7).flex_none().items_center()
      .when(p.focused, el => el.bg(t.selected))
      .hover(s => s.bg(t.hover)).cursor_pointer()
      .when(Boolean(t.pill), el => el.bg(p.focused ? t.selected : t.pill).border_2().border_color(t.border).rounded(15).mb(4).font_medium())
      .when(Boolean(t.vn), el => el.rounded(12).mb(1))
      .tooltip(p.cwd ? `${name} in ${p.cwd}` : name)
      .on_hover((over, cx) => {
        if (over) this.hovered = id;
        else if (this.hovered === id) this.hovered = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: p.pane }))
      .child(pic ?? div().w(15).flex_none().text_size(10).font_bold().text_color(t.dim).child(">_"))
      .child(h_flex().flex_1().min_w(0).items_center().gap(5)
        .child(div().flex_none().text_color(p.focused ? t.foreground : t.muted).child(name))
        .when(Boolean(folder), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${folder}`))))
      .when(this.hovered === id && Boolean(p.program?.shell), el => el.child(
        div().id(`close-${id}`).p(2).rounded(4).flex_none().text_color(t.dim).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Close this terminal")
          .on_click((_e, cx) => {
            cx.stop_propagation();
            this.hovered = null;
            closeAgents([{ pane: p.pane, tab: p.tab, space, address: p.terminal }]);
            cx.notify();
          })
          .child(svg("mods/workspace-chrome/x.svg").size(13))));
  }

  // "Close all" on the Idle heading: the first click asks, a second within 4 s closes.
  closeAll(t, members) {
    const asking = Date.now() < this.confirmClose;
    return h_flex().id("close-idle").h(20).px(6).rounded(5).flex_none().items_center().text_size(11)
      .text_color(asking ? t.foreground : t.dim).when(asking, el => el.bg(t.hover))
      .cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip(asking ? "Click again to close them" : "Close every idle session")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (Date.now() < this.confirmClose) {
          this.confirmClose = 0;
          closeAgents(members.map(m => m.agent));
        } else {
          this.confirmClose = Date.now() + 4000;
          cx.timer.after(4100, cx => cx.notify());
        }
        cx.notify();
      })
      .child(asking ? `Close ${members.length}?` : "Close all");
  }

  subRow(t, parent, { terminal: k, status, lines }, shown, listed, byPriority, nested = false) {
    const pic = appIcon(k.program, 14, t);
    return h_flex().id(`helper-${parent}-${k.address}`).h(26).pl(nested ? 46 : 28).pr(8).rounded(7).flex_none().items_center()
      .when(k.address === shown, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
      .on_click(() => run(listed.has(k.address) ? "pane.focus" : "terminal.peek", { terminal: k.address }))
      .children(lines.map(line => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(line), el => el.border_l(1.5).border_color(t.input))
        .when(line === "└" || line === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().min_w(0).truncate().text_color(k.address === shown ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(mark(t, status, byPriority));
  }

  // The agents, their helpers' trees and each one's status, shared by both views.
  prepare() {
    const all = terminals();
    if (this.persist) this.restorePins(all);
    const list = agents().map(agent => {
      const request = this.pendingPins.get(agent.address);
      if (!request?.visible) return agent;
      if (request.accepted && agent.pinned === request.pinned) {
        this.pendingPins.delete(agent.address);
        return agent;
      }
      return { ...agent, pinned: request.pinned };
    });
    const listed = new Map(list.map(a => [a.address, a.status]));
    const families = new Map();
    for (const k of all) {
      if (!k.parent || k.state !== "live") continue;
      if (!families.has(k.parent)) families.set(k.parent, []);
      families.get(k.parent).push(k);
    }
    const tree = (parent, lead = []) => {
      const members = families.get(parent) ?? [];
      return members.flatMap((k, i) => {
        const last = i === members.length - 1;
        const status = listed.get(k.address) ?? (k.status === "error" ? "blocked" : k.status === "done" ? "idle" : k.status);
        return [{ terminal: k, status, lines: [...lead, last ? "└" : "├"] }, ...tree(k.address, [...lead, last ? "" : "│"])];
      });
    };
    const helpers = new Map(list.map(a => [a.address, tree(a.address)]));
    const nested = new Set([...helpers.values()].flatMap(ks => ks.map(k => k.terminal.address)));
    const status = a => [a.status, ...helpers.get(a.address).map(k => k.status === "done" ? "idle" : k.status)]
      .reduce((top, next) => urgency(next) > urgency(top) ? next : top, null);
    const now = Date.now();
    this.track(list, now);
    return { list, listed, helpers, nested, status, now, all };
  }

  // The agents under each space's row in the spaces list: space id -> rows (agents with
  // their helpers), pinned first within a space. Agents whose space isn't listed go under null.
  // Publishes the navigation order as drawn: space by space.
  // `shells` (Sweetheart): each space's plain terminals follow its agents (helpers and
  // terminals in a space that isn't listed are left out).
  bySpace(t, sp, { shells = false } = {}) {
    const { list, listed, helpers, nested, now, all } = this.prepare();
    const known = new Set(sp.map(s => s.id));
    const groups = new Map();
    for (const a of list.filter(a => a.pinned || !nested.has(a.address))) {
      const key = known.has(a.space) ? a.space : null;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(a);
    }
    for (const members of groups.values()) members.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    const ordered = [...sp.flatMap(s => groups.get(s.id) ?? []), ...(groups.get(null) ?? [])];
    setAgentOrder(ordered.map(a => a.address));
    const titles = labelsFor(ordered);
    const shown = focused()?.agent;
    const choices = helperChoices();
    const rows = new Map();
    for (const [key, members] of groups) rows.set(key, members.flatMap(a => {
      const kids = helpers.get(a.address);
      const forced = kids.some(k => k.status === "blocked");
      const folded = (choices[a.address] ?? layoutOptions().helpers === "folded") && !forced;
      return [this.row(t, a, titles.get(a.address), kids, now, false, folded, forced, true),
        ...(folded ? [] : kids.map(k => this.subRow(t, a.address, k, shown, listed, false, true)))];
    }));
    if (shells) {
      const spaceOf = new Map(sp.flatMap(s => (s.tabs ?? []).map(tab => [tab.id, s.id])));
      const agentPanes = new Set(list.map(a => a.pane));
      const helperTerminals = new Set(all.filter(k => k.parent).map(k => k.address));
      for (const p of panes()) {
        const space = spaceOf.get(p.tab);
        if (!p.terminal || !space || agentPanes.has(p.pane) || p.status || p.program?.agent || helperTerminals.has(p.terminal)) continue;
        if (!rows.has(space)) rows.set(space, []);
        rows.get(space).push(this.shellRow(t, p, space));
      }
    }
    return rows;
  }

  rows(t, rail) {
    const { list, listed, helpers, nested, status, now } = this.prepare();
    const top = list.filter(a => rail || a.pinned || !nested.has(a.address)).map(a => ({ agent: a, state: status(a) }));
    const byPriority = !groupedBySpace();
    if (byPriority) top.sort((a, b) => urgency(b.state) - urgency(a.state)
      || this.changed[b.agent.address].at - this.changed[a.agent.address].at
      || b.agent.seq - a.agent.seq);
    const pinned = top.filter(item => item.agent.pinned);
    const rest = top.filter(item => !item.agent.pinned);

    const ordered = [...pinned, ...rest];
    setAgentOrder(ordered.map(({ agent }) => agent.address));
    // A fixed cell centered in the rail: the rail is wider where window buttons sit above it.
    if (rail) return ordered.map(({ agent: a }, i) => h_flex().flex_none().justify_center().child(h_flex().id(`agent-${a.address}`).w(36).h(26).px(1).gap(3)
      .rounded(6).flex_none().items_center().when(a.focused, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .tooltip(`${a.space_name} · ${a.tab_name}`).on_click(() => run("pane.focus", { pane: a.pane }))
      .child(h_flex().flex_1().min_w(0).justify_end().child(appIcon(a.program, 15, t) ?? div().text_color(a.focused ? t.foreground : t.muted).child(String(i + 1))))
      .child(mark(t, a.status, true))));

    const titles = labelsFor(ordered.map(({ agent }) => agent));
    const shown = focused()?.agent;
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", members: pinned }] : [];
    for (const item of rest) {
      const { agent, state } = item;
      const section = state ?? "idle";
      const id = byPriority ? `status-${section}` : `space-${agent.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(item);
      else groups.push({ id, label: byPriority ? sections[section] : agent.space_name, members: [item], state: byPriority ? section : null });
    }
    return groups.flatMap(({ id, label, members, state }) => {
      const idle = state === "idle";
      const open = idle ? this.idleOpen : !this.folded.has(id);
      const top = members.reduce((top, { agent }) => urgency(agent.status) > urgency(top) ? agent.status : top, null);
      const header = h_flex().id(`agent-section-${id}`).mt(4).h(26).px(8).gap(7).flex_none().items_center().text_size(11.5)
        .text_color(idle ? t.muted : t[state] ?? t.dim).child(div().font_medium().truncate().child(label))
        .when(byPriority || !open, el => el.child(div().text_color(t.dim).child(String(members.length))))
        .rounded(7).hover(s => s.bg(t.hover)).cursor_pointer()
        .on_click((_e, cx) => {
          if (idle) {
            this.idleOpen = !open;
            if (this.persist) localStorage.setItem("idle.open", String(this.idleOpen));
          } else if (open) this.folded.add(id);
          else this.folded.delete(id);
          cx.notify();
        })
        .child(div().flex_1())
        .when(idle, el => el.child(this.closeAll(t, members)))
        .when(!open && !byPriority && top && top !== "idle", el => el.child(mark(t, top, true)))
        .when(!open || idle, el => el.child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(13).text_color(t.dim)));
      const choices = helperChoices();
      return [header, ...(open ? members.flatMap(({ agent: a }) => {
        const kids = helpers.get(a.address);
        const forced = kids.some(k => k.status === "blocked");
        // Until the person chooses, the layout's option decides; a helper that needs you always shows.
        const folded = (choices[a.address] ?? layoutOptions().helpers === "folded") && !forced;
        return [this.row(t, a, titles.get(a.address), kids, now, byPriority, folded, forced),
          ...(folded ? [] : kids.map(k => this.subRow(t, a.address, k, shown, listed, byPriority)))];
      }) : [])];
    });
  }
}
