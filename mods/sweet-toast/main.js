// Sweetheart's notifications (the layout root's "toast"). Herdr's own "<agent> finished" and
// "<agent> needs you" toasts close at once: the date-sim phone pops its own dialogue box for
// those. Everything else (errors, notify() from mods) is drawn as a polka-dot dialogue box.
// Click to run its action and dismiss it.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, checking } from "herdr";

const AGENT_TOAST = /^(.+) (finished|needs you)$/;
const PINK = "#ffbde1", PLUM = "#a83a78", INK = "#5a3a52";
const MARK = { error: "#e0446a", warning: "#ffb347", success: "#ff7eb6", info: "#c9a7ff" };

export default class SweetToast extends View {
  render(cx) {
    const p = props() ?? {};
    if (p.action?.name === "agent.focus" && AGENT_TOAST.test(p.title ?? "")) {
      if (!checking() && !this.closed) { this.closed = true; closeOverlay(p.overlay); }
      return div();
    }
    const text = v => p.fitHeight ? div().child(v) : div().truncate().child(typeof v === "string" ? v.split("\n", 1)[0] : v);
    return div().id("toast").relative()
      .when(p.fitHeight, el => el.w_full().min_h(70).flex_none())
      .when(!p.fitHeight, el => el.size_full())
      .bg("#fff7fb").border_3().border_color(PINK).rounded(14).overflow_hidden().cursor_pointer()
      .on_click(() => { if (p.action?.name) run(p.action.name, p.action.args ?? {}); closeOverlay(p.overlay); })
      .child(image("mods/date-sim/art/dots.svg").absolute().top(0).left(0).size_full())
      .child(h_flex().relative().when(!p.fitHeight, el => el.size_full()).px(16).py(10).gap(12).items_center()
        .child(p.icon ? image(p.icon).w(20).h(20).flex_none() : div().flex_none().text_size(16).text_color(MARK[p.level] ?? MARK.info).child("♥"))
        .child(v_flex().flex_1().min_w(0)
          .child(text(p.title ?? "").font_bold().text_size(13).text_color(PLUM))
          .when(Boolean(p.body), el => el.child(text(p.body).text_size(12).text_color(INK)))))
      .child(div().absolute().right(8).bottom(2).text_size(10).text_color("#e0559b").loop("opacity", { from: 0.15, to: 1, period: 900 }).child("▼"));
  }
}
