// sweet-card.js: Sweetheart's dialogue-box card for the side panels (Files, Changes, Usage), so
// they look like the expanded sidebar (mods/chat-side, cardTheme and cardSlice in its main.js):
// cream, pale polka dots that fade in down the card under a cream wash, plum text, pink tints.
// Identical copies live in mods/chat-files, mods/chat-changes and mods/usage (a mod can't import
// another mod's files): change one, copy it to the other two. Used when the block's props have
// "sweet": true; the layout's "panel-card" gives the cream, the 3 px pink border and radius 16.
import { div, image, PathBuilder, Background } from "gpui-kit";

export const CREAM = "#fff7fb", PINK = "#ffbde1", PLUM = "#a83a78", INK = "#5a3a52";
const DOTS_FADE = 640; // px down the card where the wash has cleared, as in the sidebar

// Readable on cream: the theme's pale pinks and pastel ANSI colours turned dark.
export const cardTheme = t => ({
  ...t, background: CREAM, foreground: INK, muted: "#8a5a7c", dim: "#b0628f", hover: "#ffe3f0",
  selected: "#ffd0e6", border: "#ffd6ea", raised: "#fbe2ee", input: PINK, accent: "#e0559b",
  solid: "#e0559b", solid_foreground: "#ffffff", blocked: "#b87400", error: "#c8324e",
  ansi1: "#c8324e", ansi2: "#2f8a3e", ansi3: "#9a6a00", ansi4: "#3d64b8", ansi5: "#a83a9a", ansi6: "#18877a",
});

// The card's backdrop, first children of the mod's root (which must be relative): the dots at
// 1:1 (mods/chat-side/dots.svg) and the cream wash over their top. GPUI clips children to
// rectangles only, never to rounded corners, so a backdrop filling the root painted square
// corners over the border's inner curve. It is drawn twice instead, in two clipped strips that
// cross like a plus and leave out the four R x R corner squares (R: radius 16 less the 3 px
// border), where only the root's own rounded cream shows. Each copy is shifted back by its
// strip's offset, so the pattern and the wash line up across both.
export const R = 13;
const layer = (dx, dy) => [
  image("mods/chat-side/dots.svg").absolute().left(-dx).top(-dy).w(960).h(1800),
  globalThis.window.paint_path(
    PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build(),
    Background.linear_gradient(180, Background.stop(`${CREAM}f2`, 0.45), Background.stop(`${CREAM}00`, 1)))
    .absolute().top(-dy).left(0).w_full().h(DOTS_FADE),
];
export const cardBackdrop = () => [
  div().absolute().top(0).bottom(0).left(R).right(R).overflow_hidden().children(layer(R, 0)),
  div().absolute().top(R).bottom(R).left(0).right(0).overflow_hidden().children(layer(0, R)),
];

// The mod's root in the card: rounded to the border's inner curve, padded as the card was.
export const inCard = el => el.relative().rounded(R).bg(CREAM).px(8).py(6);

// The panel's title as the dialogue box's name tag (pink, a white rim, bold plum, a ♥), as the
// sidebar's "♥ Spaces" heading.
export const cardTag = title => div().h(24).px(11).flex().flex_none().gap(5).items_center().rounded(12).bg(PINK)
  .border_2().border_color("#ffffff").text_size(12).font_bold().text_color(PLUM).child("♥").child(title);
