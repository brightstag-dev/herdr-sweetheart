import { View, div, image, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { agents, checking, keys, layout, openOverlay, props, run, spaces, theme, updates, window, setShared } from "herdr";
import { AgentList, groupedBySpace } from "./agents.js";
import { SidebarMenu, formatShortcut, icon } from "./menus.js";
import { SpaceList } from "./spaces.js";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, sidebarMode, rememberWidth, toggleSidebar } from "./sidebar.js";

// props.sweet (Sweetheart, 2026-12-12): the sidebar sits straight on the scene, so its controls
// are drawn like the scene's ♥ Cast button: pale pink pills with a pink border and pink text.
// sweetTheme() swaps the colours every row is drawn with, and adds "pill" (a row's own fill),
// which spaces.js and agents.js read; headings become dark see-through tags, like the names
// under the faces. Without the prop (Claude Chat) nothing changes.
const PILL = "#fff5facc", PILL_BORDER = "#f7a8cb", PILL_TEXT = "#d94b91";
const sweetTheme = t => ({
  ...t, pill: PILL, foreground: "#a8326e", muted: "#b8487f", dim: "#c9659a", hover: "#ffffff",
  selected: "#ffd0e6", border: PILL_BORDER, raised: "#ffffff", input: PILL_BORDER, accent: "#e0559b",
  working: "#e0559b", blocked: "#c98a00", done: "#3f9a4b", idle: "#a88ea0", unknown: "#a88ea0",
});

// The expanded sidebar (2026-12-12, at the person's request: "nicer and more like the messages
// notification popup") is date-sim's dialogue box: a cream card with pale polka dots and a soft
// pink border, plum text, a pink name tag for the heading, and plain rows (no pill each) that
// take a pink tint when hovered or current. cardTheme() is what every row is drawn with; "vn"
// marks it for spaces.js and agents.js. The folded rail keeps sweetTheme's pills.
const CREAM = "#fff7fb", PINK = "#ffbde1", PLUM = "#a83a78", INK = "#5a3a52";
const cardTheme = t => ({
  ...t, vn: true, foreground: INK, muted: "#8a5a7c", dim: "#c06a9c", hover: "#ffe3f0",
  selected: "#ffd0e6", border: "#ffd6ea", raised: "#ffffff", input: PINK, accent: "#e0559b",
  working: "#e0559b", blocked: "#c98a00", done: "#3f9a4b", idle: "#b39aab", unknown: "#b39aab",
});
const DOT = 22; // dots.svg's pattern step
const DOTS_FADE = 640; // how far down the spaces slice the cream wash reaches (see cardSlice)

// The expanded sidebar's card (see cardSlice): the panel card's margins. Sweetheart's footer block
// is CARD_FOOT_EXTRA taller than the 32 px it was, so the card's bottom margin and border fit.
const CARD_EDGE = 14, CARD_TOP = 10, CARD_BOTTOM = 22, CARD_FOOT_EXTRA = 25;
// Sweetheart's folded rail (2026-12-12, at the person's request): its buttons are the window
// buttons' size (chat-tabs: 28 px pills, 16 px icons), the expand button alone at the top, no
// spaces, and This computer over Settings at the bottom. The two don't fit the 57 px footer
// block one over the other, so This computer ends the spaces block and Settings starts the
// footer, RAIL_GAP apart (the window buttons' gap).
const RAIL_BUTTON = 28, RAIL_GAP = 8;

export default class SheetSide extends View {
  init(_props, cx) {
    const options = props();
    if (options?.menu) { this.menu = new SidebarMenu(options, cx); return; }
    this.part = options?.part ?? "spaces";
    this.sweet = Boolean(options?.sweet);
    const persist = !checking();
    if (this.part === "spaces") {
      this.spaces = new SpaceList(cx, persist);
      // Each space lists its agents under it (an accordion), so no separate Agents block is needed.
      this.agents = new AgentList(cx, persist);
      this.scroll = ScrollHandle.new();
    } else if (this.part === "agents") {
      this.agents = new AgentList(cx, persist);
    }
  }

  // big (Sweetheart's folded rail): the size of the window's minimize / maximize / close pills.
  button(t, id, glyph, label, action, big = false) {
    if (t.pill) return h_flex().id(id).size(big ? RAIL_BUTTON : 26).flex_none().items_center().justify_center().rounded_full()
      .bg(PILL).border_2().border_color(PILL_BORDER).text_color(PILL_TEXT).hover(s => s.bg("#ffffff")).cursor_pointer().tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(icon(glyph, big ? 16 : 14));
    return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(t.vn ? 13 : 7)
      .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(icon(glyph, 15));
  }

  search(t, mac, width) {
    const hint = formatShortcut(keys().find(k => k.section === "global" && k.action === "app.palette")?.keys, mac);
    return h_flex().id("sheet-search").h(28).flex_1().min_w(0).items_center().px(9).gap(8).rounded(7)
      .bg(t.hover).text_color(t.dim).hover(s => s.bg(t.selected).text_color(t.foreground)).cursor_pointer()
      .when(Boolean(t.pill), el => el.rounded(14).bg(PILL).border_2().border_color(PILL_BORDER).text_color(PILL_TEXT).font_semibold()
        .hover(s => s.bg("#ffffff").text_color(PILL_TEXT)))
      .when(Boolean(t.vn), el => el.rounded(14).bg("#ffffff").border_1().border_color(PINK).text_color(t.dim)
        .hover(s => s.bg(t.hover).text_color(PLUM)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run("app.palette"))
      .child(image("frame/welcome/herdr.png").size(16).rounded(4).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child("Search or run"))
      .when(Boolean(hint) && width >= 210, el => el.child(div().flex_none().text_size(11).child(hint)));
  }

  top(t, narrow, mac, width) {
    const label = narrow ? "Expand sidebar" : sidebarMode() === "hide" ? "Hide sidebar" : "Fold sidebar";
    const toggle = this.button(t, "sheet-sidebar-toggle", "sidebar", label,
      toggleSidebar, this.sweet && narrow);
    const hasLights = mac && !window()?.fullscreen;
    if (narrow) {
      // The bottom expand button stays clear of the native title bar at any zoom.
      const rail = h_flex().size_full().justify_center();
      return hasLights && window()?.titlebar === "none" ? rail : rail.pt(11).items_center().child(toggle);
    }

    // The window buttons take this row's left side, so the search field sits under them.
    // pt(11): the row's middle meets the tab labels' (46 - 35/2), one line across the top.
    // In Sweetheart's card (see cardSlice) the row is centred in what the card leaves of it.
    const pt = this.card ? 0 : 11;
    if (hasLights) return h_flex().size_full().pt(pt).pr(8).items_center().justify_end().child(toggle);
    return h_flex().size_full().pt(pt).pl(10).pr(8).gap(3).items_center().child(this.search(t, mac, width)).child(toggle);
  }

  // "Agents 12": the window has no status row to count them. Grouped by space, no
  // "Needs you" group says how many need you, so the heading does.
  agentsTitle(t) {
    const list = agents();
    const needs = groupedBySpace() ? list.filter(a => a.status === "blocked").length : 0;
    return h_flex().gap(6).items_center().child("Agents")
      .when(list.length > 0, el => el.child(div().text_color(t.dim).opacity(0.8).child(String(list.length))))
      .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
  }

  // "Spaces 2 need you": with agents inside their spaces, the heading counts who needs you.
  spacesTitle(t) {
    const needs = agents().filter(a => a.status === "blocked").length;
    return h_flex().gap(6).items_center().child("Spaces")
      .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
  }

  heading(t, title) {
    // The dialogue box's name tag: pink, a white rim, bold plum.
    if (t.vn) return h_flex().h(32).flex_none().px(2).items_center().justify_between()
      .child(title ? h_flex().h(24).px(11).gap(5).items_center().rounded(12).bg(PINK).border_2().border_color("#ffffff")
        .text_size(12).font_bold().text_color(PLUM).child("♥").child(title) : div());
    if (t.pill) return h_flex().h(30).flex_none().px(2).items_center().justify_between()
      .child(title ? h_flex().h(20).px(9).items_center().rounded(10).bg("#00000066").text_size(11.5).font_semibold()
        .text_color("#ffffff").child(title) : div());
    return h_flex().h(30).flex_none().px(8).items_center().justify_between()
      .text_size(11.5).font_medium().text_color(t.dim).child(title);
  }

  machineButton(t, big = false) {
    const machine = spaces().find(s => s.active)?.machine ?? null;
    return this.button(t, "sheet-machines", machine ? "server" : "monitor", machine ?? "This computer",
      () => openOverlay({ mod: "chat-side", kind: "popup", width: 220, height: 320, props: { menu: "machines" } }), big);
  }

  footer(t, narrow) {
    const machine = spaces().find(s => s.active)?.machine ?? null;
    const label = machine ?? "This computer";
    const openMachines = () => openOverlay({ mod: "chat-side", kind: "popup", width: 220, height: 320,
      props: { menu: "machines" } });
    const { app, mode } = updates();
    const big = this.sweet && narrow;
    const settings = this.button(t, "sheet-settings", "settings", "Settings", () => run("app.settings"), big)
      .relative().when(Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading))), el => el.child(div().absolute().top(3).right(3).size(5).rounded_full().bg(t.accent)));
    if (big) return v_flex().size_full().pt(RAIL_GAP).items_center().child(settings);
    if (narrow) return h_flex().size_full().items_center().justify_center()
      .child(this.button(t, "sheet-machines", machine ? "server" : "monitor", label, openMachines).w(22))
      .child(settings.w(22));

    // A hairline like the one over Agents: a long list ends here instead of running into the footer.
    return h_flex().size_full().px(8).items_center().justify_between().border_t(1).border_color(t.border)
      .child(h_flex().id("sheet-machines").h(28).min_w(0).px(8).gap(9).items_center().rounded(7)
        .text_size(12.5).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().on_click(openMachines)
        .when(Boolean(t.pill), el => el.rounded(14).px(10).bg(PILL).border_2().border_color(PILL_BORDER).text_color(PILL_TEXT).font_semibold()
          .hover(s => s.bg("#ffffff").text_color(PILL_TEXT)))
        .when(Boolean(t.vn), el => el.rounded(14).px(10).font_semibold().hover(s => s.bg(t.hover).text_color(PLUM)))
        .child(icon(machine ? "server" : "monitor", 15))
        .child(div().min_w(0).truncate().child(label)).child(icon("chevron-down", 13)))
      .child(settings);
  }

  revealSpace() {
    if (this.spaces.activeAt >= 0) this.scroll.scroll_to_item(this.spaces.activeAt);
  }

  cancelSpaceDrag(cx) {
    if (this.spaces.pressed === null) return;
    this.spaces.pressed = this.spaces.over = null;
    cx.notify();
  }

  spaceList(t, narrow, mac, width) {
    // Sweetheart's folded rail lists no spaces (the face cards show them): only This computer, at the bottom.
    if (this.sweet && narrow) return v_flex().size_full().justify_end().items_center().child(this.machineButton(t, true));
    const searchRow = mac && !narrow && !window()?.fullscreen;
    const allSpaces = spaces();
    const agentRows = this.agents.bySpace(t, allSpaces, { shells: this.sweet });
    this.spaces.agentRows = agentRows;
    const spaceRows = this.spaces.rows(t, narrow, allSpaces);
    // Agents whose space isn't listed (yet): shown after the spaces, never dropped.
    const stray = narrow ? [] : agentRows.get(null) ?? [];
    const active = allSpaces.find(s => s.active)?.id;
    if (active !== this.revealed || this.spaces.activeAt !== this.revealedAt || this.narrow !== narrow) {
      this.revealed = active;
      this.revealedAt = this.spaces.activeAt;
      this.narrow = narrow;
      this.revealSpace();
    }
    return v_flex().size_full().min_h(0).text_size(13)
      .on_window_mouse_move((e, cx) => {
        if (e.pressed_button !== "left") this.cancelSpaceDrag(cx);
      })
      .when(searchRow, el => el.child(h_flex().flex_none().px(8).child(this.search(t, mac, width))))
      .child(this.heading(t, narrow ? "" : this.spacesTitle(t)).mt(1).mx(narrow ? 0 : 8)
        .when(narrow, el => el.justify_center().px(0))
        .child(this.button(t, "sheet-new-space", "plus", "New space", () => run("space.new"))))
      .child(v_flex().id("sheet-spaces").flex_1().min_h(0).px(narrow ? 0 : 8)
        .overflow_y_scrollbar().mode("hover").track_scroll(this.scroll)
        .on_size_change((_size, cx) => {
          if (this.spaces.activeAt < 0) return;
          this.revealSpace();
          cx.notify();
        })
        .on_mouse_up("left", (_e, cx) => this.cancelSpaceDrag(cx))
        .children(spaceRows)
        .when(stray.length > 0, el => el.child(this.heading(t, "Other agents").mt(4)).children(stray)));
  }

  agentList(t, narrow) {
    const grouped = groupedBySpace();
    const sort = this.button(t, "sheet-agent-sort", grouped ? "layers" : "clock",
      `Sort agents: ${grouped ? "Grouped by space" : "Priority"}`,
      () => openOverlay({ mod: "agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }));
    return v_flex().size_full().min_h(0).text_size(13)
      .when(!narrow, el => el.child(this.heading(t, this.agentsTitle(t)).mx(8).mt(6).child(sort)))
      .when(!narrow && agents().length === 0, el => el.child(div().px(16).text_size(12).line_height("18px").text_color(t.dim)
        .tooltip("Older versions and agents inside tmux may not report it.")
        .child("Agents show up here once they report their status.")))
      .child(v_flex().id("sheet-agents").flex_1().min_h(0).px(narrow ? 0 : 8)
        .overflow_y_scrollbar().mode("hover").children(this.agents.rows(t, narrow)))
      .when(narrow, el => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("sheet-agents-expand").text_color(t.dim).hover(s => s.text_color(t.foreground)).tooltip("Expand sidebar")
          .on_click(toggleSidebar).child("»"))));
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
    if (this.menu) return this.menu.render(theme());
    const root = layout();
    const node = findNode(root, SIDEBAR.id);
    const width = node?.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
    const narrow = !expanded(width);
    const t = !this.sweet ? theme() : narrow ? sweetTheme(theme()) : cardTheme(theme());
    if (this.part === "top") rememberWidth(root, node);
    this.card = this.sweet && !narrow && (this.part === "top" || this.part === "foot" || this.part === "spaces");
    let body;
    switch (this.part) {
      case "top": body = this.top(t, narrow, window()?.platform === "macos", width); break;
      case "foot": body = this.footer(t, narrow); break;
      case "agents": return this.agents ? this.agentList(t, narrow) : div().size_full();
      default: body = this.spaces ? this.spaceList(t, narrow, window()?.platform === "macos", width) : div().size_full();
    }
    if (this.card) return this.cardSlice(root, body);
    return body;
  }

  // Sweetheart, expanded (2026-12-12, at the person's request): the sidebar is a card, drawn as
  // date-sim's dialogue box (see cardTheme): cream, pale polka dots, a 3 px soft pink border,
  // radius 16. The sidebar is three blocks (top, spaces, foot), so each draws its slice of the
  // card; the margins are the Files panel's: 14 px from the window's edge, 10 above, 22 below.
  // The dots are dots.svg at 1:1 behind each slice; the spaces slice shifts its copy so the
  // pattern runs on from the top slice's (the footer's hairline hides the seam below).
  // The folded rail is drawn as before.
  cardSlice(root, body) {
    const bw = 3, r = 16;
    const topInner = (findNode(root, "sidebar-top")?.size?.px ?? 46) - CARD_TOP - bw;
    const dots = shift => image("mods/chat-side/dots.svg").absolute().left(0).top(-shift).w(960).h(1800);
    // Readability (2026-12-12, at the person's request): the dots fade in down the card. The top
    // slice (search) has none; the spaces slice is washed with cream from its top, solid behind
    // the first rows and clear by DOTS_FADE px down, so the list reads on plain cream and the
    // pattern shows in the empty room below it.
    const wash = globalThis.window.paint_path(
      PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build(),
      Background.linear_gradient(180, Background.stop(`${CREAM}f2`, 0.45), Background.stop(`${CREAM}00`, 1)))
      .absolute().top(0).left(0).w_full().h(DOTS_FADE);
    const slice = (shift, withDots = true, washed = false, back = []) => v_flex().relative().size_full().min_h(0).overflow_hidden().bg(CREAM).border_color(PINK)
      .border_l(bw).border_r(bw).when(withDots, el => el.child(dots(shift))).when(washed, el => el.child(wash)).children(back)
      .child(v_flex().relative().size_full().min_h(0).child(body));
    if (this.part === "top") return div().size_full().pl(CARD_EDGE).pt(CARD_TOP)
      .child(slice(0, false).border_t(bw).rounded_tl(r).rounded_tr(r));
    // GPUI clips to rectangles, not rounded corners, so dots filling the footer painted square
    // corners over the border's inner curve. Its dots are two clipped strips that leave out the
    // bottom R x R corners (R: r less the border), each copy shifted back to keep the pattern.
    const R = r - bw;
    if (this.part === "foot") return div().size_full().pl(CARD_EDGE).pb(CARD_BOTTOM)
      .child(slice(0, false, false, [
        div().absolute().top(0).bottom(0).left(R).right(R).overflow_hidden()
          .child(image("mods/chat-side/dots.svg").absolute().left(-R).top(0).w(960).h(1800)),
        div().absolute().top(0).bottom(R).left(0).right(0).overflow_hidden().child(dots(0)),
      ]).border_b(bw).rounded_bl(r).rounded_br(r));
    return div().size_full().pl(CARD_EDGE).child(slice(topInner % DOT, true, true));
  }
}
