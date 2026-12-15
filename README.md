# Sweetheart, a dating-sim layout for Herdr

Your coding agents as visual-novel characters. Each agent stands in a sunlit classroom, and its
conversation plays out as dialogue in a rose chat box. Faces along the top switch agents, a flip
phone buzzes when someone replies, and hearts grow as you talk. All the art is original, and you
can load your own characters.

[![Sweetheart](preview.png)](media/sweetheart-sizzle.mp4)

**▶ [Watch the 30-second tour](media/sweetheart-sizzle.mp4)**: moods that follow each reply,
choice bubbles, the phone, the side panels, the drawer, the plain terminal, and importing a
character. The screenshot and video use a cast loaded from the author's own character folder;
those characters aren't included.

## Install

Ask the agent in your Herdr window:

> Add the layout herdr.dev/layouts/brightstag-dev/sweetheart

It follows Herdr's own steps: it reads the files, copies `layouts/`, `mods/`, `themes/` and
`backgrounds/` into `~/.config/herdr-app`, checks each mod, and switches to the layout.

By hand: copy those four folders into `~/.config/herdr-app`, keeping existing files, then run
`herdr-app do layout.switch '{"name":"sweetheart"}'`. Ctrl+Shift+L switches back to your own
layout.

### Hooks (recommended)

Two small Claude Code hooks let the dialogue find each terminal's conversation and show the
agent's questions as choices. Merge `hooks/claude-code.json` into `~/.claude/settings.json`.
For Codex, merge `hooks/codex.json` into `~/.codex/hooks.json`, with `<HOME>` replaced by your
home folder. The hooks do nothing outside Herdr and never block a session.

## Your own characters

Open **♥ Cast**, then **Load folder…**. Each character is a folder holding `card.png` and
`icon.png`, with an optional `background.png` and `card_<mood>.png` / `icon_<mood>.png` pairs
for moods. All the images are the same 16:9 size. **Restore default cast** brings back the
built-in five.

## Good to know

- The mods run `hc`, `node`, `git` and, on Windows, PowerShell. The Usage panel reads your
  Claude sign-in (`~/.claude/.credentials.json`) to fetch your usage limits from Anthropic.
- Windows is the most tested. On macOS and Linux, pasting files and composing folder characters
  don't work yet.
- Settings > Look has the theme's options: the default agent, a default model and effort for
  new Claude Code agents, the chat box size, the sidebar button, space marks and helpers.

The dialogue font, [Departure Mono](https://departuremono.com) by Helena Zhang, ships in
`mods/date-sim/fonts/` under the SIL Open Font License. Aa Text changes it.

`RECIPE.md` describes the layout in full, for rebuilding or changing it.
`tools/sync-from-herdr.cjs` refreshes this repo from a Herdr home, leaving out personal files.
