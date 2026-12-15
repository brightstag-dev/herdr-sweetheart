// Usage panel (beside Files and Changes): Claude's and Codex's usage limits and Jira
// Automation's monthly allowance. The numbers come from usage.js in this folder
// (run with node), which caches them in .cache/usage-cache.json and asks each service
// at most every 5 minutes; the refresh button asks now. Jira settings (allowance,
// reset day, repos Jira dispatches to) are in usage-config.json.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, props, checking, setShared, appHome } from "herdr";
import { cardTheme, cardBackdrop, inCard, cardTag } from "./sweet-card.js";

const POLL_MS = 5 * 60 * 1000;
const TICK_MS = 60 * 1000;
// usage.js beside this file, in whichever Herdr home is running (HERDR_APP_HOME or the default).
// Single quotes and forward slashes only: double quotes in a node -e argument don't survive Windows' command line.
const helper = () => `require('${`${appHome()}/mods/usage/usage.js`.replace(/\\/g, "/").replace(/'/g, "\\'")}')`;

const pctColor = (t, p) => (p >= 90 ? t.ansi1 : p >= 70 ? t.blocked : t.ansi2);

// "2:10pm" today, "Tue 2:10pm" within the week, else "Dec 31 4pm". Formatted by
// hand: Herdr's script engine ignores toLocale* options.
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function clock(at, short) {
  const h = at.getHours() % 12 || 12, m = at.getMinutes(), ap = at.getHours() < 12 ? "am" : "pm";
  return short && m === 0 ? `${h}${ap}` : `${h}:${String(m).padStart(2, "0")}${ap}`;
}
function when(ms) {
  // Resets land a few hundred ms before the hour: round to the minute.
  const at = new Date(Math.round(ms / 60000) * 60000), now = new Date();
  if (at.toDateString() === now.toDateString()) return clock(at);
  if (at - now < 6 * 86400000) return `${DAYS[at.getDay()]} ${clock(at)}`;
  return `${MONTHS[at.getMonth()]} ${at.getDate()} ${clock(at, true)}`;
}

// "3d 4h", "2h 10m", "5m".
function until(ms) {
  let m = Math.max(0, Math.round((ms - Date.now()) / 60000));
  const d = Math.floor(m / 1440); m -= d * 1440;
  const h = Math.floor(m / 60); m -= h * 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

function ago(ms) {
  if (!ms) return "never";
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`;
}

export default class Usage extends View {
  init(_props, cx) {
    this.data = null;
    this.loading = false;
    if (checking()) return;
    this.load(cx, false);
    const poll = (cx) => { this.load(cx, false); cx.timer.after(POLL_MS, poll); };
    const tick = (cx) => { cx.notify(); cx.timer.after(TICK_MS, tick); };
    cx.timer.after(POLL_MS, poll);
    cx.timer.after(TICK_MS, tick);
  }

  load(cx, force) {
    if (this.loading) return;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("node", ["-e", helper(), ...(force ? ["--force"] : [])], { timeout: 60000 });
        if (r.code === 0) { this.data = JSON.parse(r.stdout); this.failure = null; }
        else this.failure = (r.stderr || `node exited ${r.code}`).trim().split("\n")[0];
      } catch (e) {
        this.failure = String(e?.message ?? e);
      }
      this.loading = false;
      cx.notify();
    });
  }

  bar(t, pct, color) {
    const p = Math.min(100, Math.max(0, pct));
    return div().h(6).w_full().rounded(3).bg(t.raised).overflow_hidden()
      .child(div().h_full().rounded(3).bg(color).w(`${p}%`));
  }

  heading(t, title, note) {
    return h_flex().px(14).pt(14).pb(6).gap(8).items_center()
      .child(div().text_size(11).font_medium().text_color(t.muted).child(title.toUpperCase()))
      .child(div().flex_1())
      .when(Boolean(note), (el) => el.child(div().text_size(10.5).text_color(t.dim).child(note)));
  }

  // A service's limits as bars: Claude (its usage service) or Codex (its last reply's report).
  limits(t, key, title) {
    const c = this.data?.[key];
    const rows = (c?.limits ?? []).map((l, i) => {
      const expired = l.resets_at && l.resets_at < Date.now();
      const pct = expired ? 0 : Math.round(l.percent ?? 0);
      return v_flex().id(`${key}-${i}`).px(14).py(7).gap(5)
        .child(h_flex().items_center().gap(8)
          .child(div().flex_1().min_w(0).truncate().child(l.label))
          .child(div().text_size(12).font_medium().text_color(expired ? t.dim : pctColor(t, pct)).child(expired ? "reset" : `${pct}%`)))
        .child(this.bar(t, pct, pctColor(t, pct)))
        .when(Boolean(l.resets_at) && !expired, (el) => el.child(div().text_size(11).text_color(t.dim)
          .child(`Resets ${when(l.resets_at)} · in ${until(l.resets_at)}`)));
    });
    return v_flex()
      .child(this.heading(t, title, c?.at ? (key === "codex" ? `as of its last reply, ${ago(c.at)}` : `updated ${ago(c.at)}`) : null))
      .children(rows)
      .when(!rows.length, (el) => el.child(div().px(14).py(6).text_color(t.dim).child(this.loading ? "Loading…" : "No usage yet")))
      .when(Boolean(c?.error), (el) => el.child(div().px(14).py(4).text_size(11).text_color(t.blocked).child(c.error)));
  }

  jira(t) {
    const j = this.data?.jira;
    if (!j) return v_flex().child(this.heading(t, "Jira automation")).child(div().px(14).py(6).text_color(t.dim).child(this.loading ? "Loading…" : "No data"));
    const line = (label, value, color) => h_flex().px(14).py(4).gap(8).items_center()
      .child(div().flex_1().text_color(t.muted).child(label))
      .child(div().font_medium().text_color(color ?? t.foreground).child(value));
    const usageUrl = j.site ? `https://${j.site}/jira/settings/automation` : null;
    return v_flex()
      .child(this.heading(t, "Jira automation", `updated ${ago(j.at)}`))
      .when(j.allowance != null, (el) => el.child(line(`Allowance${j.plan ? ` (${j.plan})` : ""}`, `${j.allowance} ${j.unit} / month`)))
      .child(line("Resets", `${when(j.resets_at)} · in ${until(j.resets_at)}`))
      .child(line("Runs that reached GitHub", `${j.dispatches ?? "?"}`, j.allowance && j.dispatches >= j.allowance * 0.7 ? t.blocked : null))
      .child(div().px(14).pt(4).pb(6).text_size(11).text_color(t.dim)
        .child("Each run that reached GitHub used at least one step. Failed web requests and other rules use steps too, and only Jira can count them."))
      .when(Boolean(j.error), (el) => el.child(div().px(14).py(4).text_size(11).text_color(t.blocked).child(j.error)))
      .when(Boolean(usageUrl), (el) => el.child(h_flex().px(14).pt(2)
        .child(div().id("jira-usage").h(26).px(10).flex().items_center().gap(6).rounded(7).border_1().border_color(t.border)
          .text_size(12).text_color(t.foreground).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => cx.open_url(usageUrl))
          .child("Exact usage in Jira ↗"))));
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
    const sweet = props()?.sweet === true;
    const t = sweet ? cardTheme(theme()) : theme();
    const bare = props()?.bare === true;
    return v_flex().id("usage").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(sweet, (el) => inCard(el).children(cardBackdrop()))
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child(sweet ? cardTag("Usage") : (bare ? div().font_medium() : div().font_semibold()).child("Usage"))
        .child(div().flex_1())
        .child(div().id("usage-refresh").size(24).flex().items_center().justify_center().rounded(6)
          .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
          .tooltip("Refresh now").accessibility_label("Refresh now")
          .on_click((_e, cx) => this.load(cx, true))
          .child(svg("mods/usage/refresh.svg").size(13).when(this.loading, (el) => el.spin(900)))))
      .child(v_flex().id("usage-body").flex_1().min_h(0).overflow_y_scroll().pb(14)
        .child(this.limits(t, "claude", "Claude"))
        .child(div().mx(14).mt(10).h(1).bg(t.border))
        .child(this.limits(t, "codex", this.data?.codex?.plan ? `Codex (${this.data.codex.plan})` : "Codex"))
        // Jira only when usage-config.json names a site (it isn't shared with the layout).
        .when(Boolean(this.data?.jira?.site), el => el.child(div().mx(14).mt(10).h(1).bg(t.border)).child(this.jira(t)))
        .when(Boolean(this.failure), (el) => el.child(div().px(14).py(8).text_size(11).text_color(t.ansi1).child(this.failure))));
  }
}
