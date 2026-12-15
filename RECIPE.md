# Sweetheart

A visual-novel look for Herdr. Each agent is a character standing in a sunlit pink classroom.
The conversation shows as dialogue in a translucent rose box at the bottom, under a name tag.
Faces along the top switch agents, a flip phone pops up when someone replies, and hearts grow
the longer you talk. The room and five fallback characters are original; the default cast is a
folder of fan characters (Doki Doki Literature Club and The Lord of the Rings) shipped in
`mods/date-sim/cast/`. You can load your own characters from a folder.

![Sweetheart](preview.png)

## What you see

Left to right: the sidebar (folded to a 44 px rail by default), the scene, and the Files /
Changes / Usage panel (hidden until opened, 480 px). The window background is
`backgrounds/sweetheart/room.png`, cover-fit. Every column above it is transparent
(`#00000000`), so the room shows edge to edge. Theme `sweetheart` (`themes/sweetheart.json`:
background `#b44d84`, foreground `#fff7fb`, accent `#ff7eb6`), font Geist Mono 400/600,
`terminal_opacity` 0, no title bar.

- **Top strip** (136 px). On the left are the faces, grouped into one see-through card per space.
  Each card has the space's name on a coloured tab and a round face (with the character's name)
  for each agent, plus a dashed "+" to start an agent in that space. Plain shells get their
  program's icon on a round tile. On the right are pink pills (`#fff5facc`, a 2 px `#f7a8cb`
  border, bold `#d94b91` text): ♥ Cast, Files, Changes, Usage, then the window buttons.
- **Scene.** The shown agent's character, drawn at 1.12× the scene's height so the chat box cuts
  it at the chest. A character loaded from a folder has no standing art: its card is composed
  over its own background and becomes the window background.
- **Name tag** (42 px row above the box). A 28 px pill to expand the chat, then a pink tab with
  the character's name, then a status pill with a mood line (or "You: …" for your earlier message
  while you scroll up), and "× Close" at the right edge.
- **Chat box.** Rose `#a94283f2`, rounded, floating above the room and centred: at most 1500 px
  wide with Chat box "Default", 1180 px with "Mid-size". It shows either:
  - the dialogue: the conversation as visual-novel lines in the dialogue font (yours and hers),
    code in dark plum blocks with a copy link, pictures inline, and a text box with a Send
    button; or
  - the agent's own terminal.
- **Menu row** (38 px, inside the box at the bottom): Dialogue/Terminal, Aa Text, New date, Next
  space; then, on the right, the Model and Effort pills ("Opus 5.5 ▾", "High effort ▾"), the
  hearts (♥ × 5, filled by affection) and ▶ for the next agent.
- **Phone** (right of the box). A small pink flip phone with a badge counting agents that have
  news.
- **Sidebar.** Folded: a rail with three 28 px pills, the expand button at the top, and This
  computer over Settings at the bottom. Expanded (268 px): a cream card (`#fff7fb`, a 3 px
  `#ffbde1` border, radius 16) with pale pink polka dots that fade in down the card. It holds
  the spaces and conversations, each row with its character's face, and "♥ Spaces" as a
  name-tag heading.
- **Side panel.** The same cream polka-dot card, holding Files, Changes (git diff) or Usage
  (Claude and Codex usage limits).

## How it behaves

- **Agent status** shows on each face as a bubble at its top right:
  - working: typing hearts and a pulsing pink halo;
  - done (a reply you haven't seen): a bobbing "♥ new!";
  - blocked: a bobbing amber "!";
  - idle: no bubble, and the face is faded (except the agent on screen).
- Hovering a face drops a "♥ TALKING ABOUT" card with the agent's topic (its terminal title).
- Clicking a face shows that agent. The "+" on a card starts the default agent in that space;
  right-clicking it opens Herdr's new-agent menu.
- **The phone.** When an agent you're not looking at finishes or gets blocked, a polka-dot
  dialogue box pops out of the phone for 7 s, with its name, topic and the first words of the
  reply. Clicking the phone lists everyone with news; clicking an entry shows that agent.
- **Dialogue.** It reads Claude Code's (or Codex's) conversation log.
  - Sending pastes your text into the terminal and presses Enter.
  - A question from the agent (AskUserQuestion) shows as a choice card with pills, and your
    pick is typed for you. A permission prompt switches to the terminal and back when it ends.
  - Hovering her last reply offers ⑂ Fork chat from here, ⧉ Copy and ↺ Rewind.
  - Right-clicking any paragraph gives Copy, Copy message, Quote this and Open link.
  - Ctrl+V of an image attaches it, and `chat-attach` previews it under the box.
  - The draft and the quotes are kept per agent and survive mod reloads.
- **Expand** (the pill left of the name tag, or palette "Sweetheart: Expand or shrink chat")
  grows the box up to just under the faces and back. The text never moves while it does.
- **Model and Effort pills** (Claude Code and Codex) open a cream menu. Picking a choice types
  `/model <name>` or `/effort <level>` into the agent. The pills read the current values off the
  agent's screen, and its log, every 6 s.
- **Aa Text** opens the text-size, colour-palette and font picker for the dialogue and the box.
  The dialogue's default font is Departure Mono at 14 px, bundled in `mods/date-sim/fonts/`
  (SIL Open Font License, `OFL-DepartureMono.txt`), so it needs no install.
- **Hearts.** One, plus one for every two replies in this chat, up to five.
- **Each finished reply** moves a folder character to its next look (mood).
- **Notifications** use `sweet-toast`: Herdr's own "<agent> finished/needs you" toasts are closed
  at once, since the phone covers them; other toasts are polka-dot dialogue boxes.
- **Settings > Look** options:
  - New agent (what "+" and New date start);
  - Default model and Default effort (start flags for new Claude Code agents, default "Claude
    Code's own");
  - Chat box (Default / Mid-size);
  - Sidebar button (fold to rail / hide);
  - Space marks (colour / letter);
  - Helpers (show / folded).

## Built from

Layout `layouts/sweetheart.json`:

```
row root
  column sidebar 268px: chat-side {part: top|spaces|foot, sweet: true}
  row work
    column work-main
      row top-strip 136px: faces (date-sim {part: faces}) | tabs (chat-tabs {tabs: false, sweet: true, cast: true}, 500px)
      row work-body > column vn
        block scene (date-sim {part: scene})
        row box-row
          box-left | column box-col (max 1180/1500)
            nameplate (date-sim {part: nameplate}, 42px)
            column box (#a94283f2)
              stack vn-view: dialogue (date-sim {part: dialogue}) | main (tab: active)
              attach (chat-attach {sweet: true})
              vn-menu (date-sim {part: menu}, 38px)
          column box-right 230px: phone (date-sim {part: phone})
        box-bottom 22px
    column panel 480px, hidden
      panel-tabs (chat-tabs, same props, 46px)
      panel-card (#fff7fb, 3px #ffbde1, radius 16): stack panel-body of files (chat-files),
        changes (chat-changes), usage (usage), each {bare: true, sweet: true}
```

The root also sets `terminal_menu: chat-menu`, `toast: sweet-toast` and `link_handlers: [date-sim]`.

Mods:

| Mod | What it does |
|---|---|
| `date-sim` | Every Sweetheart part: scene, faces, nameplate, dialogue, menu, phone, the Cast manager, and popups (fonts, tune, ctx, lightbox). Its helpers: `cast.js` (characters, kept in shared `date-sim.*`), `tune.js` (Model/Effort), `kinds.js` and `agents/*.cjs` (what each agent kind can do, and how to read its log), `dialogue.cjs`, `import-cast.cjs` with `compose-stage.ps1`, and `hook/*.cjs`. |
| `chat-side` | Sidebar: spaces, conversations, the rail, and the cream card. |
| `chat-tabs` | Top bar with pills and window buttons. |
| `chat-attach` | Previews of attached images under the box. |
| `chat-files` | File tree and preview. |
| `chat-changes` | Git changes (a clone of Herdr's `changes`). |
| `usage` | Usage limits. |
| `chat-menu` | Terminal right-click menu. |
| `sweet-toast` | Notifications. |

`chat-files`, `chat-changes` and `usage` each hold the same `sweet-card.js`.

What the mods use:

- **Herdr functions and commands:** `agents()`, `terminals()`, `spaces()`, `panes()`,
  `layout()`, `layoutOptions()`, `shared`/`setShared`, `openOverlay`, `knownAgents`, `tab.new`,
  `agent.focus`, `pane.focus`, `terminal.paste`, `terminal.send_key`, `layout.resize`,
  `layout.show`/`hide`, and `herdr-app do layout.set` (through `exec`, since the tree is deeper
  than 16 levels).
- **Programs it runs:**
  - `hc` (`read`, `send`, `get`, `label`, `machine`);
  - `node` (the `.cjs` helpers);
  - `git` (Changes, Files, sidebar);
  - `powershell` (clipboard, image sizes, composing cast cards; Windows);
  - `explorer`/`open`/`xdg-open` (opening files and folders);
  - `code.cmd` (chat-menu);
  - `gh` (Usage, only when `usage-config.json` names Jira repos).
- **Network:** `usage` reads the Claude sign-in from `~/.claude/.credentials.json` and asks
  Anthropic's usage endpoint for the limits.
- **Art:** `mods/date-sim/art/*.svg` (made by `art/make-art.cjs`). The room is made by
  `art/make-scene.cjs` → `art/room.svg` and rendered to
  `backgrounds/sweetheart/room.png` (1920×1080) with headless Edge.

Claude Code hooks, in `hooks/claude-code.json` (merge into `~/.claude/settings.json`):

- `hook/session.cjs` on SessionStart and UserPromptSubmit records which log each Herdr terminal
  writes (`.cast/sessions/<terminal>.json`).
- `hook/ask.cjs` on PreToolUse, matcher `AskUserQuestion`, records a question as it is asked
  (`.cast/asks/`).

Both do nothing outside Herdr (no `$HC_TERMINAL_ID`), never print and always exit 0.
`hooks/codex.json` is the same for Codex (`~/.codex/hooks.json`, absolute path).

## Watch out

- **Windows first.** Pasting files, inline picture sizes, the lightbox's copy and composing
  folder characters use PowerShell. On macOS and Linux those parts do nothing, and the rest
  works.
- **Without the hooks**, the dialogue guesses each terminal's log (the newest one whose title
  matches the tab), questions don't show as choice cards, and the Model pill shows the model
  only while Claude Code's banner or `/model`'s answer is on screen.
- **Mods can't import each other's files.** `sweet-card.js` is copied into three mods: change
  one, copy it to the others. Shared state is the only link between mods (`date-sim.*`,
  `chat-pane.seen`, `space.colors`).
- **GPUI clips to rectangles only.** A backdrop inside a rounded card is drawn as two strips
  crossing like a plus that leave out the 13×13 corners; otherwise square corners show over the
  border's curve.
- **The dialogue's scroll area is always 3000 px tall**, held to the bottom of a clipping box,
  so expanding never moves the text. Its top spacer is a child, not padding: padding is counted
  again past the end.
- `layout.resize` on `scene` is refused while the Chat box option sets its size, so Expand
  weights `box-row` 200 instead.
- **The layout file gets rewritten.** The scene changes the root background with
  `herdr-app do layout.set` for folder characters, and the new-agent choices are refreshed
  from the installed agents (`agent-option.cjs`).
- Timers and async work started from a click may never run, so every timer is made in `init()`.
- `InputState.new` works only in `init()` or event handlers.
- **Cast folders:** each character is a folder holding `card.png` and `icon.png` (16:9,
  1672×941), optional `background.png`, and `card_<mood>.png`/`icon_<mood>.png` pairs. The
  built-in characters are 2:3 (600×900).
- **Default cast:** `mods/date-sim/cast/` (DDLC/ and LOTR/). It is loaded while
  `.cast/folder.txt` doesn't exist yet, and by "Restore default cast"; if the folder is missing,
  both fall back to the five built-in characters without an error.
- Questions with more than 9 options can't be answered from the choice card (they're typed as
  number keys).
- The ids `panel`, `panel-body`, `tabs`, `panel-tabs`, `box-row`, `box-left`, `box-right`,
  `vn-view` and `scene` are used by the mods. Keep them.

## Done when

- `herdr-app check` passes for all nine mods, and `layout.switch {"name":"sweetheart"}` shows
  the room, the faces strip and the rose box.
- A new Claude Code agent from "+" gets a character, a face with a working bubble, and its
  replies as dialogue in the box.
- Typing in the box and pressing Send reaches the agent. A question the agent asks shows as
  choice pills, and picking one answers it.
- The expand pill grows the box to just under the faces and back, without the text moving.
- The Model pill shows the agent's model. Picking "Sonnet" types `/model sonnet` and the pill
  then reads Sonnet.
- With Settings > Look > Default model set to Haiku, a new agent from New date starts with
  `--model haiku`.
- A reply from an agent you aren't looking at pops a dialogue box out of the phone, and the
  phone's badge counts it.
- Opening Files, Changes and Usage shows the cream polka-dot card, with no square corners
  inside its rounded border.
