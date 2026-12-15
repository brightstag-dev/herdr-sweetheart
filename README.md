# Sweetheart, a dating-sim layout for Herdr

Your coding agents as visual-novel characters. Each agent stands in a sunlit classroom, and its
conversation plays out as dialogue in a rose chat box. Faces along the top switch agents, a flip
phone buzzes when someone replies, and hearts grow as you talk. It comes with a cast of fan
characters from Doki Doki Literature Club and The Lord of the Rings, each with nine moods, and
you can load your own characters.

[![Sweetheart](preview.png)](media/sweetheart-sizzle.mp4)

**▶ [Watch the 30-second tour](media/sweetheart-sizzle.mp4)**: moods that follow each reply,
choice bubbles, the phone, the side panels, the drawer, the plain terminal, and importing a
character. The screenshot and video use the cast that comes with it.

## Install

Ask the agent in your Herdr window:

> Add the layout herdr.dev/layouts/brightstag-dev/sweetheart

It follows Herdr's own steps: it reads the files, copies `layouts/`, `mods/`, `themes/` and
`backgrounds/` into `~/.config/herdr-app`, checks each mod, and switches to the layout. The cast
is in `mods/date-sim/cast/` (about 215 MB of pictures), so it is installed with the mods and
loads the first time Sweetheart opens.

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
for moods. All the images are the same 16:9 size.

The default cast is `mods/date-sim/cast/`: fan versions of characters from Doki Doki Literature
Club (`DDLC/`) and The Lord of the Rings (`LOTR/`), the ones in the screenshot and video. Another
folder replaces it until you choose **Restore default cast**, which brings it back. To use only
one of its two groups, load that folder. Without `mods/date-sim/cast/`, the default is five
original characters drawn for Sweetheart.

### Make characters with the dating-sim skill

`skills/dating-sim` is a [Codex](https://developers.openai.com/codex) skill that draws a whole
character in that shape, from a text description or one reference picture: a scene, the
background without the character, a cut-out card, nine moods (happy, smirking, embarrassed,
surprised, seductive, worried, sad, thinking, proud) and a round face icon for each. It uses
Codex's own image generation, so it needs no API key, and it doesn't work in agents that can't
make images.

1. Copy `skills/dating-sim` to `~/.codex/skills/dating-sim`. Its helper needs Python 3 and
   Pillow (`pip install -r requirements.txt`).
2. Ask Codex, for example:
   > Create a dating sim character: a cheerful librarian with round glasses and a cardigan

   or give it a picture and ask for a dating sim character from it. It makes one picture at a
   time, checks each, and saves the character in its own folder under `output/`.
3. In Sweetheart, open **♥ Cast**, **Load folder…**, and choose that `output` folder. Every
   character in it is loaded.

The same skill can fill in a character's missing moods ("fix my dating sim characters in
<folder>") or redraw all of its moods ("regenerate the moods for <folder>").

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
`tools/sync-from-herdr.cjs` refreshes this repo from a Herdr home (and the skill from Codex),
leaving out personal files.
